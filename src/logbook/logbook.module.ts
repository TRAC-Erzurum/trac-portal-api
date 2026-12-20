import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { entities } from './entities';
import { controllers } from './controllers';
import { services } from './services';
import { Operator } from '../operator/entities/operator.entity';
import { Attendee } from '../net/entities/attendee.entity';
import { Net } from '../net/entities/net.entity';

@Module({
  imports: [TypeOrmModule.forFeature([...entities, Operator, Attendee, Net])],
  controllers: controllers,
  providers: services,
  exports: services,
})
export class LogbookModule {}
