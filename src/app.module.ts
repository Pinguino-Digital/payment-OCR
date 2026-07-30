import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { ExtractModule } from './extract/extract.module';

@Module({
  imports: [ConfigModule, ExtractModule],
})
export class AppModule {}
