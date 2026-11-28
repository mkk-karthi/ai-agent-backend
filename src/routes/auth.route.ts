import { Router } from "express";
import { validate } from "../middlewares/validate.middleware";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "../modules/auth.schema";
import { asyncHandler } from "../utils/async-handler";
import { authController } from "../controllers/auth.controller";
import { userController } from "../controllers/user.controller";
import { authenticate } from "../middlewares/auth.middleware";
import passport from "../config/passport";
import { env } from "../config/env";
import { verifyCaptcha } from "../middlewares/captcha.middleware";

const authRouter = Router();

// Initialize Passport (stateless — no sessions, JWT-only)
authRouter.use(passport.initialize());

authRouter.post(
  "/register",
  verifyCaptcha("register"),
  validate(registerSchema),
  asyncHandler(authController.register),
);
authRouter.post(
  "/login",
  verifyCaptcha("login"),
  validate(loginSchema),
  asyncHandler(authController.login),
);
authRouter.post("/logout", asyncHandler(authController.logout));
authRouter.post("/token", asyncHandler(authController.refreshToken));
authRouter.get("/user", authenticate, asyncHandler(userController.getAuthUser));

authRouter.post("/verify-mail/:token", asyncHandler(authController.verifyMail));
authRouter.post(
  "/forgot-password",
  verifyCaptcha("forgot_password"),
  validate(forgotPasswordSchema),
  asyncHandler(authController.forgotPassword),
);
authRouter.post(
  "/reset-password",
  verifyCaptcha("reset_password"),
  validate(resetPasswordSchema),
  asyncHandler(authController.resetPassword),
);

type OAuthProviderKey = "google" | "github";

const OAUTH_PROVIDERS: Record<OAuthProviderKey, { scope: string[]; isConfigured: () => boolean }> =
  {
    google: {
      scope: ["profile", "email"],
      isConfigured: () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    },
    github: {
      scope: ["user:email"],
      isConfigured: () => Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
    },
  };

const isOAuthProvider = (value: string): value is OAuthProviderKey =>
  Object.keys(OAUTH_PROVIDERS).some((key) => key === value);

// Unified OAuth2 routes (/auth/google, /auth/github and their callbacks)
authRouter.get("/:provider", (req, res, next) => {
  const provider = String(req.params.provider || "").toLowerCase();
  if (!isOAuthProvider(provider)) return next();

  const config = OAUTH_PROVIDERS[provider];
  if (!config.isConfigured()) {
    return res.redirect(`${env.FRONTEND_URL}/auth/login?error=${provider}_not_configured`);
  }
  return passport.authenticate(provider, { scope: config.scope, session: false })(req, res, next);
});

authRouter.get(
  "/:provider/callback",
  (req, res, next) => {
    const provider = String(req.params.provider || "").toLowerCase();
    if (!isOAuthProvider(provider)) return next();

    const config = OAUTH_PROVIDERS[provider];
    if (!config.isConfigured()) {
      return res.redirect(`${env.FRONTEND_URL}/auth/login?error=${provider}_not_configured`);
    }
    return passport.authenticate(
      provider,
      { session: false },
      (err: unknown, user: { id: string; role?: string } | false | undefined) => {
        if (err || !user) {
          return res.redirect(`${env.FRONTEND_URL}/auth/login?error=${provider}_failed`);
        }
        req.user = user;
        return next();
      },
    )(req, res, next);
  },
  asyncHandler(authController.oauthCallback),
);

export default authRouter;
