import { Injectable, OnModuleInit } from '@nestjs/common';
import sodium from 'libsodium-wrappers';
import { EnvService } from '../config/env.service';

/**
 * Authenticated encryption for at-rest secrets (payment method fields).
 * Uses XChaCha20-Poly1305 (libsodium's `crypto_secretbox` variant via
 * `crypto_aead_xchacha20poly1305_ietf`). The encryption key is configured via
 * the `DATA_ENCRYPTION_KEY` environment variable (32 bytes hex).
 */
@Injectable()
export class EncryptionService implements OnModuleInit {
  private key!: Uint8Array;
  private ready = false;

  constructor(private readonly env: EnvService) {}

  async onModuleInit(): Promise<void> {
    await sodium.ready;
    const hex = this.env.get('DATA_ENCRYPTION_KEY');
    this.key = sodium.from_hex(hex);
    if (this.key.length !== sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES) {
      throw new Error(
        `DATA_ENCRYPTION_KEY must be ${sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES} bytes (got ${this.key.length})`,
      );
    }
    this.ready = true;
  }

  encryptJson(value: unknown): Buffer {
    if (!this.ready) throw new Error('EncryptionService not ready');
    const plaintext = sodium.from_string(JSON.stringify(value));
    const nonce = sodium.randombytes_buf(
      sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
    );
    const cipher = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      plaintext,
      null,
      null,
      nonce,
      this.key,
    );
    return Buffer.concat([Buffer.from(nonce), Buffer.from(cipher)]);
  }

  decryptJson<T = any>(blob: Buffer | Uint8Array): T {
    if (!this.ready) throw new Error('EncryptionService not ready');
    const NB = sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES;
    const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
    const nonce = buf.subarray(0, NB);
    const cipher = buf.subarray(NB);
    const plain = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      cipher,
      null,
      nonce,
      this.key,
    );
    return JSON.parse(sodium.to_string(plain)) as T;
  }
}
