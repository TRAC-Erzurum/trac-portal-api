import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserController } from './controllers/user.controller';
import { UserService } from './services/user.service';
import { User } from './entities/user.entity';
import { OperatorBranchMembership } from '../branch/entities/operator-branch-membership.entity';
import { OperatorModule } from '../operator/operator.module';
import { BranchModule } from '../branch/branch.module';
import { AuthModule } from '../auth/auth.module';
import { CallSignModule } from '../call-sign/call-sign.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, OperatorBranchMembership]),
    forwardRef(() => OperatorModule),
    forwardRef(() => BranchModule),
    forwardRef(() => AuthModule),
    forwardRef(() => CallSignModule),
  ],
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
