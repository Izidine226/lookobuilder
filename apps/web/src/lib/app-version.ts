const v = process.env.NEXT_PUBLIC_APP_VERSION;
if (!v) {
  throw new Error("NEXT_PUBLIC_APP_VERSION is not set (see next.config.ts env)");
}

export const APP_VERSION = v;
