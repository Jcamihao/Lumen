import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { HouseService } from './house.service';

/**
 * Visao "Casa" do plano Familia (item 13, fatia 4). Modulo proprio para nao criar ciclo com o
 * AccessScopeModule (que ja importa o BillingModule); a rota continua sob o prefixo do grupo.
 */
@ApiTags('billing')
@ApiBearerAuth()
@Controller('billing/group/house')
export class HouseController {
  constructor(private readonly houseService: HouseService) {}

  @Get()
  @ApiOperation({ summary: 'Saldo e gastos do mes so do compartilhado do grupo Familia, com divisao por pessoa' })
  getHouse(@CurrentUser() user: AuthenticatedUser) {
    return this.houseService.getHouse(user.sub);
  }
}
