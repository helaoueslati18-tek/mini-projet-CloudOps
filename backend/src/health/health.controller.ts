import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';

// Sondes de santé (publiques) utilisées par l'ALB, Docker Compose et CodeDeploy
@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService) {}

  // Liveness : le processus répond (health check des target groups de l'ALB)
  @Public()
  @Get()
  live() {
    return { status: 'ok' };
  }

  // Readiness : la base répond aussi (validation de déploiement)
  @Public()
  @Get('ready')
  async ready() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ready', database: 'up' };
  }
}
