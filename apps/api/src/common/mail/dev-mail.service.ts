import { Injectable } from "@nestjs/common";

import { JsonLogger } from "../../common/logger/json.logger";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export abstract class MailService {
  abstract send(message: MailMessage): Promise<void>;
}

/**
 * Development transport: writes the message to the JSON log.
 *
 * Phase 11 (SaaS onboarding) replaces this with a real provider (Resend/SES).
 * Until then production logs an error **without** the message body, so a reset
 * token never lands in a production log.
 */
@Injectable()
export class DevMailService extends MailService {
  private readonly logger = new JsonLogger("mail");

  async send(message: MailMessage): Promise<void> {
    if (process.env.NODE_ENV === "production") {
      this.logger.error("No mail provider configured; email was not sent", {
        to: message.to,
        subject: message.subject,
      });
      return;
    }

    this.logger.log("email (development transport)", {
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}
