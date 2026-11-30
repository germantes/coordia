interface PasswordResetMessage {
  readonly to: string;
  readonly link: string;
}

export class PasswordResetMailbox {
  private readonly messages = new Map<string, PasswordResetMessage>();

  send(message: PasswordResetMessage): void {
    this.messages.set(message.to, message);
  }

  latestFor(email: string): PasswordResetMessage | undefined {
    return this.messages.get(email);
  }
}
