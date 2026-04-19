import type { Request, Response, NextFunction } from "express";
import geoip from "geoip-lite";

function clientIp(req: Request): string | undefined {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string") {
    return xf.split(",")[0]?.trim();
  }
  return req.socket.remoteAddress ?? undefined;
}

export function clientRegionMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const cf = req.headers["cf-ipcountry"];
  if (typeof cf === "string" && cf.length === 2) {
    req.inferredCountryCode = cf.toUpperCase();
    next();
    return;
  }
  const ip = clientIp(req);
  if (ip) {
    const g = geoip.lookup(ip);
    if (g?.country) {
      req.inferredCountryCode = g.country;
    }
  }
  next();
}
