import type { Request, Response } from "express";
import type { AuthService } from "./auth.service.js";
import {
  loginSchema,
  refreshSchema,
  registerCustomerSchema,
  registerSalonSchema,
} from "./auth.dto.js";
import { AppError } from "../../common/errors.js";

export class AuthController {
  constructor(private readonly auth: AuthService) {}

  registerSalon = async (req: Request, res: Response): Promise<void> => {
    const body = registerSalonSchema.parse(req.body);
    const data = await this.auth.registerSalon(body);
    res.status(201).json(data);
  };

  registerCustomer = async (req: Request, res: Response): Promise<void> => {
    const body = registerCustomerSchema.parse(req.body);
    const data = await this.auth.registerCustomer(body);
    res.status(201).json(data);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = loginSchema.parse(req.body);
    const data = await this.auth.login(body);
    res.json(data);
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    const body = refreshSchema.parse(req.body);
    const data = await this.auth.refresh(body.refreshToken);
    res.json(data);
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
    await this.auth.logout(req.user.sub);
    res.status(204).send();
  };
}
