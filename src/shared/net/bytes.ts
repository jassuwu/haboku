/** Growable byte writer and bounds-checked reader. Integers are varints up to 2^53. */

export class Writer {
  buf = new Uint8Array(1024);
  n = 0;

  reset(): this {
    this.n = 0;
    return this;
  }
  private room(k: number): void {
    if (this.n + k <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  u8(v: number): void {
    if (this.n >= this.buf.length) this.room(1);
    this.buf[this.n++] = v;
  }
  u16(v: number): void {
    this.u8(v & 255);
    this.u8((v >>> 8) & 255);
  }
  /** Non-negative integer. */
  uv(v: number): void {
    this.room(8);
    while (v > 0x7fffffff) {
      this.buf[this.n++] = (v % 128) | 128;
      v = Math.floor(v / 128);
    }
    while (v > 127) {
      this.buf[this.n++] = (v & 127) | 128;
      v >>>= 7;
    }
    this.buf[this.n++] = v;
  }
  /** Signed integer. */
  zz(v: number): void {
    this.uv(v < 0 ? -v * 2 - 1 : v * 2);
  }
  bytes(b: Uint8Array): void {
    this.room(b.length);
    this.buf.set(b, this.n);
    this.n += b.length;
  }
  /** A copy safe to hand to a socket. */
  done(): Uint8Array<ArrayBuffer> {
    return this.buf.slice(0, this.n) as Uint8Array<ArrayBuffer>;
  }
}

export class Reader {
  buf: Uint8Array;
  i = 0;
  constructor(buf: Uint8Array) {
    this.buf = buf;
  }
  get left(): number {
    return this.buf.length - this.i;
  }
  u8(): number {
    if (this.i >= this.buf.length) throw new RangeError('short message');
    return this.buf[this.i++]!;
  }
  u16(): number {
    const a = this.u8();
    return a | (this.u8() << 8);
  }
  uv(): number {
    let v = 0;
    let m = 1;
    for (let k = 0; k < 8; k++) {
      const b = this.u8();
      v += (b & 127) * m;
      if (b < 128) return v;
      m *= 128;
    }
    throw new RangeError('varint too long');
  }
  zz(): number {
    const u = this.uv();
    return u % 2 ? -(u + 1) / 2 : u / 2;
  }
  /** A count that must be sane, so a corrupt message cannot make us loop or allocate. */
  count(max: number): number {
    const n = this.uv();
    if (n > max) throw new RangeError(`count ${n} > ${max}`);
    return n;
  }
}
