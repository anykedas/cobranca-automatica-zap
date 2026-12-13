import { prisma } from '../config/index.js';
import { startOfDay, endOfDay, addDays, startOfMonth, endOfMonth } from 'date-fns';

export class StatsService {
  async getDashboardStats() {
    const now = new Date();
    const todayStart = startOfDay(now);
    const todayEnd = endOfDay(now);
    const upcomingLimit = endOfDay(addDays(now, 3));
    const monthStart = startOfMonth(now);
    const monthEnd = endOfMonth(now);

    const [
      totalCustomers,
      activeCustomers,
      overdueCustomers,
      upcomingCustomers,
      dueTodayCustomers,
      dueTomorrowCustomers,
      sentMessages,
      failedMessages,
      openedContactsToday,
      confirmedContactsToday,
      awaitingContacts,
      paymentsThisMonth
    ] = await Promise.all([
      prisma.customer.count(),
      prisma.customer.count({ where: { status: 'ACTIVE' } }),
      prisma.customer.count({ where: { status: 'ACTIVE', dueDate: { lt: todayStart } } }),
      prisma.customer.count({ where: { status: 'ACTIVE', dueDate: { gte: todayStart, lte: upcomingLimit } } }),
      prisma.customer.count({ where: { status: 'ACTIVE', dueDate: { gte: todayStart, lte: todayEnd } } }),
      prisma.customer.count({ where: { status: 'ACTIVE', dueDate: { gte: startOfDay(addDays(now, 1)), lte: endOfDay(addDays(now, 1)) } } }),
      prisma.messageHistory.count({ where: { status: 'SENT' } }),
      prisma.messageHistory.count({ where: { status: 'FAILED' } }),
      prisma.messageHistory.count({ where: { status: 'OPENED', openedAt: { gte: todayStart, lte: todayEnd } } }),
      prisma.messageHistory.findMany({ where: { status: 'SENT', sentAt: { gte: todayStart, lte: todayEnd }, customerId: { not: null } }, select: { customerId: true }, distinct: ['customerId'] }),
      prisma.messageHistory.findMany({ where: { status: 'OPENED', customerId: { not: null } }, select: { customerId: true }, distinct: ['customerId'] }),
      prisma.payment.aggregate({
        where: { paidAt: { gte: monthStart, lte: monthEnd } },
        _sum: { amount: true },
        _count: true
      })
    ]);

    return {
      totalCustomers,
      activeCustomers,
      overdueCustomers,
      upcomingCustomers,
      dueTodayCustomers,
      dueTomorrowCustomers,
      sentMessages,
      failedMessages,
      openedContactsToday,
      confirmedContactsToday: confirmedContactsToday.length,
      awaitingContacts: awaitingContacts.length,
      revenueThisMonth: paymentsThisMonth._sum.amount ? Number(paymentsThisMonth._sum.amount) : 0,
      paymentsCountThisMonth: paymentsThisMonth._count
    };
  }
}

export const statsService = new StatsService();