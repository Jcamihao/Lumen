import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEmail, IsIn, IsOptional } from 'class-validator';

export class CreateGrantDto {
  @ApiProperty({ example: 'pessoa@exemplo.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ enum: ['INDIVIDUAL', 'SHARED', 'FAMILY'], description: 'D9: concessao de plano de grupo (SHARED ou FAMILY) vale como assinatura comum (beneficiado vira pagador).' })
  @IsIn(['INDIVIDUAL', 'SHARED', 'FAMILY'])
  plan!: 'INDIVIDUAL' | 'SHARED' | 'FAMILY';

  @ApiPropertyOptional({ description: 'Fim da concessão (ISO). Omitido = sem fim.' })
  @IsOptional()
  @IsDateString()
  endsAt?: string;
}
