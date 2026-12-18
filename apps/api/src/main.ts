import "reflect-metadata";

import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import cookieParser from "cookie-parser";

import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { BigIntInterceptor } from "./common/interceptors/bigint.interceptor";
import { RequestContextInterceptor } from "./common/interceptors/request-context.interceptor";
import { JsonLogger } from "./common/logger/json.logger";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: new JsonLogger() });
  const config = app.get(ConfigService);
  const logger = new JsonLogger("bootstrap");

  app.setGlobalPrefix("api/v1");
  app.enableShutdownHooks();
  // Auth cookies are httpOnly; the web app never reads them from JavaScript.
  app.use(cookieParser());

  const webOrigins = new Set(
    (config.get<string>("WEB_ORIGIN") ?? "http://localhost:3000")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
  if (config.get<string>("NODE_ENV") === "development" && webOrigins.has("http://localhost:3000")) {
    webOrigins.add("http://localhost:3001");
  }

  app.enableCors({ origin: [...webOrigins], credentials: true });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  // Order matters: context first (every log line gets a request id), then the
  // error shape, then money serialisation.
  app.useGlobalInterceptors(new RequestContextInterceptor(), new BigIntInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());

  const port = Number(config.get<string>("PORT") ?? 4000);
  await app.listen(port, "0.0.0.0");

  logger.log(`API listening on http://localhost:${port}/api/v1`, { port });
}

void bootstrap();
