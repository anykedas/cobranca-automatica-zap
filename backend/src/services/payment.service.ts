import { prisma } from '../config/index.js';
import { addMonths, addYears } from 'date-fns';
import { RecurrenceType } from '../types/index.js';
import { normalizeDateToNoonUtc, formatDateToBr, resolvePaidAtDate } from '../utils/date.util.js';

export class PaymentService {
  /**
   * Calcula a próxima data de vencimento com base no tipo de recorrência
   */
  calculateNextDueDate(currentDueDate: Date, recurrence: RecurrenceType): Date {
    const baseDate = new Date(currentDueDate);
    let nextDate: Date;
    switch (recurrence) {
      case 'MENSAL':
        nextDate = addMonths(baseDate, 1);
        break;
      case 'TRIMESTRAL':
        nextDate = addMonths(baseDate, 3);
        break;
      case 'SEMESTRAL':
        nextDate = addMonths(baseDate, 6);
        break;
      case 'ANUAL':
        nextDate = addYears(baseDate, 1);
        break;
      default:
        nextDate = addMonths(baseDate, 1);
        break;
    }
    return normalizeDateToNoonUtc(nextDate);
  }

  /**
   * Confirma o pagamento do cliente, grava histórico e avança o vencimento para o próximo ciclo
   */
  async markAsPaid(customerId: string, data?: { amount?: number; paidAt?: Date | string; notes?: string; dueDateReference?: string | Date }) {
    const paidAt = resolvePaidAtDate(data?.paidAt);
    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "customers" WHERE "id" = ${customerId} FOR UPDATE
      `;
      if (!locked[0]) throw new Error('Cliente não encontrado.');

      const customer = await tx.customer.findUnique({ where: { id: customerId } });
      if (!customer) throw new Error('Cliente não encontrado.');
      const currentDueDate = normalizeDateToNoonUtc(customer.dueDate);
      if (data?.dueDateReference && normalizeDateToNoonUtc(data.dueDateReference).getTime() !== currentDueDate.getTime()) {
        const conflict = new Error('O vencimento do cliente mudou. Atualize os dados antes de confirmar o pagamento.') as Error & { status: number };
        conflict.status = 409;
        throw conflict;
      }
      const cycleStart = new Date(Date.UTC(currentDueDate.getUTCFullYear(), currentDueDate.getUTCMonth(), currentDueDate.getUTCDate()));
      const cycleEnd = new Date(Date.UTC(currentDueDate.getUTCFullYear(), currentDueDate.getUTCMonth(), currentDueDate.getUTCDate() + 1));
      const existingPayment = await tx.payment.findFirst({
        where: { customerId, dueDateReference: { gte: cycleStart, lt: cycleEnd } }, select: { id: true }
      });
      if (existingPayment) {
        const conflict = new Error('O pagamento deste ciclo já foi registrado.') as Error & { status: number };
        conflict.status = 409;
        throw conflict;
      }

      const paidAmount = data?.amount !== undefined && data.amount !== null
        ? Number(data.amount)
        : (customer.amount ? Number(customer.amount) : 0);
      const nextDueDate = this.calculateNextDueDate(currentDueDate, customer.recurrence);
      const payment = await tx.payment.create({
        data: {
          customerId: customer.id,
          amount: paidAmount,
          paidAt,
          dueDateReference: currentDueDate,
          notes: data?.notes || `Pagamento registrado com sucesso. Próximo ciclo: ${formatDateToBr(nextDueDate)}`
        }
      });

      const updatedCustomer = await tx.customer.update({
        where: { id: customer.id },
        data: { dueDate: nextDueDate },
        include: { whatsapp: true }
      });

      await tx.messageHistory.updateMany({
        where: { customerId: customer.id, status: 'PENDING' },
        data: { status: 'CANCELLED', failureReason: 'Cancelado automaticamente: Fatura marcada como paga.' }
      });
      await tx.billingDispatch.updateMany({
        where: { customerId: customer.id, dueDateReference: { gte: cycleStart, lt: cycleEnd }, status: 'QUEUED' },
        data: { status: 'CANCELLED_PAID', lastErrorCode: 'CYCLE_PAID', lastError: 'Cancelado: pagamento do ciclo registrado.' }
      });
      await tx.billingDispatch.updateMany({
        where: { customerId: customer.id, dueDateReference: { gte: cycleStart, lt: cycleEnd }, status: 'SENDING' },
        data: { lastErrorCode: 'PAYMENT_RECORDED_DURING_SEND', lastError: 'Pagamento registrado enquanto o envio estava em andamento; conferir o resultado da Meta.' }
      });

      return { payment, updatedCustomer, nextDueDate };
    }, { timeout: 15_000 });

    return result;
  }

  /**
   * Obtém histórico de pagamentos de um cliente específico
   */
  async getCustomerPayments(customerId: string) {
    return await prisma.payment.findMany({
      where: { customerId },
      orderBy: { paidAt: 'desc' }
    });
  }

  /**
   * Lista os últimos pagamentos registrados no sistema
   */
  async listRecentPayments(limit = 10) {
    return await prisma.payment.findMany({
      take: limit,
      orderBy: { paidAt: 'desc' },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true
          }
        }
      }
    });
  }
}

export const paymentService = new PaymentService();
