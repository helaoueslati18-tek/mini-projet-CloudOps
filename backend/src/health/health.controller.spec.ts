import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('live répond ok sans toucher à la base', () => {
    const controller = new HealthController({} as never);
    expect(controller.live()).toEqual({ status: 'ok' });
  });

  it('ready interroge la base', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([1]) };
    const controller = new HealthController(prisma as never);
    await expect(controller.ready()).resolves.toEqual({ status: 'ready', database: 'up' });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
