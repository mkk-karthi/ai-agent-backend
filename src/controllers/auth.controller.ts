import type { Request, Response } from "express";
import { authService } from "../services/auth.service";
import { env } from "../config/env";
import { appConfig } from "../config/app.config";
import { ApiError } from "../utils/api-error";
import { sendResponse } from "../utils/api-response";

export const authController = {
  async register(req: Request, res: Response) {
    const user = await authService.register(req.body);

    sendResponse(res, 201, {}, "Register successfully");
  },

  async login(req: Request, res: Response) {
    const user = await authService.login(req.body);

    res.cookie("refresh-token", user.refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: false,
      maxAge: parseInt(appConfig.auth.jwtRefreshExpiresIn) * 24 * 60 * 60 * 1000,
    });

    sendResponse(res, 200, user, "Login successfully");
  },

  async refreshToken(req: Request, res: Response) {
    const refreshToken = req.cookies["refresh-token"] ?? null;
    if (!refreshToken) throw new ApiError(400, "Invalid token");

    const data = await authService.createAccessToken(refreshToken);

    sendResponse(res, 200, { token: data }, "Token generated successfully");
  },

  async logout(req: Request, res: Response) {
    const refreshToken = req.cookies["refresh-token"] ?? null;
    if (!refreshToken) throw new ApiError(400, "Invalid token");

    await authService.logout(refreshToken);

    sendResponse(res, 200, {}, "Logout successfully");
  },

  async verifyMail(req: Request, res: Response) {
    if (!req.params.token) throw new ApiError(400, "Token is required");

    await authService.verifyMail(req.params.token as string);

    sendResponse(res, 200, {}, "Mail verified");
  },

  async forgotPassword(req: Request, res: Response) {
    await authService.forgotPassword(req.body);

    sendResponse(res, 200, {}, "OTP sent your mail");
  },

  async resetPassword(req: Request, res: Response) {
    await authService.resetPassword(req.body);

    sendResponse(res, 200, {}, "Password updated");
  },

  async oauthCallback(req: Request, res: Response) {
    const provider = String(req.params.provider || "oauth").toLowerCase();
    const oauthUser = req.user as { id: string } | undefined;

    if (!oauthUser?.id) {
      return res.redirect(`${env.FRONTEND_URL}/auth/login?error=${provider}_failed`);
    }

    const data = await authService.oauthLogin(oauthUser.id);

    res.cookie("refresh-token", data.refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: parseInt(appConfig.auth.jwtRefreshExpiresIn) * 24 * 60 * 60 * 1000,
    });

    const params = new URLSearchParams({
      token: data.accessToken,
      provider,
    });

    return res.redirect(`${env.FRONTEND_URL}/auth/oauth/callback?${params.toString()}`);
  },
};

