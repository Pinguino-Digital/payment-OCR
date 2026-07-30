import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Auth obligatoria: sin API_KEY el endpoint quedaría abierto (gasta créditos
  // de Gemini y procesa datos de pago). Fallar al arrancar > desplegar sin auth.
  if (!app.get(ConfigService).get<string>('apiKey')) {
    throw new Error(
      'API_KEY no está seteada. Es obligatoria: genera una con ' +
        '`node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"` ' +
        'y ponla en el .env.',
    );
  }

  app.use(helmet());
  app.enableCors();
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('payment-ocr-service')
    .setDescription(
      'OCR de comprobantes de pago con Vision LLM. Sube una imagen y devuelve los datos estructurados (referencia, banco, monto, fecha).',
    )
    .setVersion('0.1.0')
    .addApiKey(
      { type: 'apiKey', name: 'x-api-key', in: 'header' },
      'api-key',
    )
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: { persistAuthorization: true },
  });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  const log = new Logger('Bootstrap');
  log.log(`payment-ocr-service escuchando en :${port}`);
  log.log(`Swagger UI en http://localhost:${port}/api/docs`);
}
bootstrap().catch((err: Error) => {
  // Salida explícita !=0 para que el orquestador (Railway) detecte el fallo de
  // arranque; no dependemos del manejo por defecto de unhandledRejection.
  new Logger('Bootstrap').error(err.message);
  process.exit(1);
});
