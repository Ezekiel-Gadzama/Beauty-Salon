import type { SignOptions, VerifyOptions } from "jsonwebtoken";

/** Options for `jwt.verify` with symmetric secrets — prevents algorithm confusion. */
export const JWT_VERIFY_HS256: VerifyOptions = {
  algorithms: ["HS256"],
};

export function signOptionsAccess(expiresIn: string): SignOptions {
  return { expiresIn, algorithm: "HS256" } as SignOptions;
}

export function signOptionsRefresh(expiresIn: string): SignOptions {
  return { expiresIn, algorithm: "HS256" } as SignOptions;
}

export function signOptionsPlatform(expiresIn: string): SignOptions {
  return { expiresIn, algorithm: "HS256" } as SignOptions;
}
