import { Module } from '@nestjs/common';
import { AccessScopeModule } from '../access-scope/access-scope.module';
import { HouseController } from './house.controller';
import { HouseService } from './house.service';

@Module({
  imports: [AccessScopeModule],
  controllers: [HouseController],
  providers: [HouseService],
})
export class HouseModule {}
