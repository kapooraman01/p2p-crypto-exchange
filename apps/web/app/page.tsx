import Link from 'next/link';

export default function HomePage() {
  return (
    <div className="flex flex-col items-center gap-8 text-center py-12">
      <div className="space-y-3">
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight">
          Peer-to-Peer Crypto Exchange
        </h1>
        <p className="text-muted-foreground max-w-2xl">
          Trade crypto directly with other users. Custodial escrow, transparent ledger, dispute
          resolution. (MVP &mdash; testnet only.)
        </p>
      </div>
      <div className="flex gap-3">
        <Link href="/signup" className="btn-primary">
          Create account
        </Link>
        <Link href="/login" className="btn-secondary">
          Log in
        </Link>
      </div>
      <p className="text-xs text-muted-foreground">
        You need to sign in before you can browse the marketplace.
      </p>
    </div>
  );
}
