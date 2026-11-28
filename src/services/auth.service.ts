import { env } from "../config/env";
import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import type {
  forgotPasswordInput,
  LoginInput,
  RegisterInput,
  resetPasswordInput,
} from "../modules/auth.schema";
import { ApiError } from "../utils/api-error";
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from "../utils/jwt";
import { comparePassword, hashPassword } from "../utils/password";
import { decryption, encryption, generateOtp, hashToken } from "../utils/cryptoUtils";
import { Role, type User } from "@prisma/client";
import { sendMail } from "../utils/mail";
import logger from "../utils/logger";

export const RoleValueMap: Record<Role, number> = {
  [Role.ADMIN]: 1,
  [Role.USER]: 2,
};

const generateUsername = (email: string): string => {
  const normalized = email.trim().toLowerCase();
  const partBeforeAt = normalized.split("@")[0] ?? "";
  const username = partBeforeAt.replace(/[^a-z0-9_]/g, "");

  return username || "user";
};

export const authService = {
  async register(input: RegisterInput) {
    // Check is mail already exist
    const existEmail = await prisma.user.findUnique({ where: { email: input.email } });
    if (existEmail) {
      throw new ApiError(409, "Email already exist");
    }

    // Hash the password
    const password = await hashPassword(input.password);

    const user = await prisma.user.create({
      data: {
        email: input.email,
        password,
        firstName: generateUsername(input.email),
        role: "USER",
        authProvider: "LOCAL",
      } as User,
      select: {
        id: true,
        email: true,
      },
    });

    await this.generateVeifyEmailToken(user.id);

    return user;
  },

  async login(input: LoginInput) {
    const user = await prisma.user.findUnique({ where: { email: input.email } });

    if (!user) {
      throw new ApiError(400, "Invalid email & password");
    }

    if (user.status != "ACTIVE") throw new ApiError(401, "Access denied");

    if (!user.password) {
      throw new ApiError(400, "Invalid email & password");
    }

    const verify = await comparePassword(input.password, user.password);

    if (!verify) {
      throw new ApiError(400, "Invalid email & password");
    }

    if (!user.mailVerifiedAt) {
      await this.generateVeifyEmailToken(user.id);
      throw new ApiError(400, "Please verify the email");
    }

    const accessToken = generateAccessToken({ userId: user.id });
    const refreshToken = generateRefreshToken({ userId: user.id });
    const refershTokenHash = hashToken(refreshToken);
    const refershTokenExpiry = new Date(
      Date.now() + parseInt(appConfig.auth.jwtRefreshExpiresIn) * 24 * 60 * 60 * 1000,
    );

    await prisma.refreshToken.create({
      data: { token: refershTokenHash, userId: user.id, expiredAt: refershTokenExpiry },
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        roleId: RoleValueMap[user.role],
        mailVerifiedAt: user.mailVerifiedAt,
        createdAt: user.createdAt,
        authProvider: user.authProvider,
        hasPassword: Boolean(user.password),
      },
      accessToken,
      refreshToken,
    };
  },

  async createAccessToken(refreshToken: string) {
    let payload;

    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw new ApiError(400, "Invalid Token");
    }

    const refershTokenHash = hashToken(refreshToken);

    const storedToken = await prisma.refreshToken.findFirst({
      where: { userId: payload.userId, token: refershTokenHash, revokedAt: null },
    });

    if (!storedToken) {
      throw new ApiError(400, "Token revoked");
    }

    try {
      const user = await prisma.user.findFirst({
        where: { id: payload.userId },
      });

      if (!user) {
        throw new ApiError(400, "Invalid Token");
      } else if (user.status != "ACTIVE") {
        await this.logout(refreshToken);
        throw new ApiError(400, "Token revoked");
      }
    } catch {
      throw new ApiError(400, "Invalid Token");
    }

    const accessToken = generateAccessToken({ userId: payload.userId });

    return accessToken;
  },

  async logout(refreshToken: string) {
    let payload;

    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      // throw new ApiError(400, "Invalid Token");
      logger.warn("Invalid Token");
      return;
    }

    const refershTokenHash = hashToken(refreshToken);

    const storedToken = await prisma.refreshToken.findFirst({
      where: { userId: payload.userId, token: refershTokenHash, revokedAt: null },
    });

    if (!storedToken) {
      // throw new ApiError(400, "Token revoked");
      logger.warn("Token revoked");
      return;
    }

    await prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: { revokedAt: new Date() },
    });
  },

  async generateVeifyEmailToken(userId: string) {
    const user = await prisma.user.findFirst({ where: { id: userId } });
    if (!user) throw new ApiError(400, "User not found");

    await prisma.session.updateMany({
      data: { expiredAt: new Date() },
      where: { key: "verifyEmailToken", userId },
    });

    const verificationToken = encryption(user.email);
    await prisma.session.create({
      data: {
        key: "verifyEmailToken",
        value: verificationToken,
        expiredAt: new Date(Date.now() + appConfig.auth.verifyMailExpiresIn * 60 * 1000),
        userId,
      },
    });

    const VerifyUrl = `${env.FRONTEND_URL}/auth/verify-email/${verificationToken}`;
    const mailContent = `<div style="font-family: Arial, sans-serif, -apple-system, BlinkMacSystemFont, &quot;Segoe UI&quot;, Roboto;">
      <h1 style="text-align:center; color: blue;">${appConfig.appName}</h1>
      <h2>Please verify your email address</h2>
      <p>Hi ${user.firstName},</p>
      <p>Thanks for signing up with us! Please click the button below to confirm your email address and activate your account.</p>
      <p>If you didn't request this, you can safely ignore this email.</p>
      <div style="margin: 10px; text-align:center;">
        <a href="${VerifyUrl}" target="_blank" style="font-size: 16px; font-weight: bold; color: #ffffff; text-decoration: none; padding: 12px 30px; display: inline-block; background-color: #414ef9; border-radius: 4px; border: 1px solid #414ef9;">Verify Email Address</a>
        </div>
      <p>BIf the above link does not work for you, copy this link and paste in a new window: <a href="${VerifyUrl}" target="_blank">${VerifyUrl}</a></p>
      <br>
      <p>Best regards,</p>
      <p>The ${appConfig.appName} Team</p>
    </div>`;
    return await sendMail(user.email, "Mail Verification", mailContent);
  },

  async verifyMail(token: string) {
    let email;
    try {
      email = decryption(token);
    } catch {
      throw new ApiError(400, "Invalid Token");
    }

    const user = await prisma.user.findFirst({ where: { email } });
    if (!user) {
      throw new ApiError(400, "Invalid Token");
    }

    const session = await prisma.session.findFirst({
      where: { key: "verifyEmailToken", value: token, userId: user.id },
    });

    if (!session) {
      throw new ApiError(400, "Invalid Token");
    } else if (!session.expiredAt || session.expiredAt < new Date()) {
      throw new ApiError(400, "Token expired");
    }

    await prisma.user.update({
      data: { mailVerifiedAt: new Date() },
      where: { id: user.id },
    });

    await prisma.session.update({
      data: { expiredAt: new Date() },
      where: { id: session.id },
    });
  },

  async forgotPassword(input: forgotPasswordInput) {
    const user = await prisma.user.findUnique({ where: { email: input.email } });

    if (!user) {
      // throw new ApiError(400, "Invalid email & password");
      logger.warn("Email not found");
      return;
    }
    await prisma.session.updateMany({
      data: { expiredAt: new Date() },
      where: { key: "resetPassword", userId: user.id },
    });

    const otp = generateOtp(6);
    const hashOtp = hashToken(otp);
    await prisma.session.create({
      data: {
        key: "resetPassword",
        value: hashOtp,
        expiredAt: new Date(Date.now() + appConfig.auth.resetPasswordExpiresIn * 60 * 1000),
        userId: user.id,
      },
    });
    const mailContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f8f9fa; font-family: 'Google Sans', Roboto, Arial, sans-serif; color: #202124;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8f9fa; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 520px; background-color: #ffffff; border: 1px solid #dadce0; border-radius: 8px; overflow: hidden;">
          <tr>
            <td style="padding: 24px 32px 18px 32px; border-bottom: 1px solid #dadce0; text-align: center;">
              <span style="font-size: 22px; font-weight: 500; color: #1a73e8; letter-spacing: -0.2px;">${appConfig.appName}</span>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 32px;">
              <h1 style="margin: 0 0 16px 0; font-size: 20px; font-weight: 400; color: #202124; text-align: center;">
                Verification code
              </h1>
              <p style="margin: 0 0 12px 0; font-size: 14px; line-height: 22px; color: #3c4043;">
                Hi ${user.firstName},
              </p>
              <p style="margin: 0 0 24px 0; font-size: 14px; line-height: 22px; color: #3c4043;">
                We received a request to reset the password for your ${appConfig.appName} account (<strong>${user.email}</strong>). Your One-Time Password (OTP) is:
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 24px 0;">
                <tr>
                  <td align="center">
                    <div style="display: inline-block; background-color: #f1f3f4; border-radius: 8px; padding: 16px 28px; font-family: 'Roboto Mono', Consolas, monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #202124;">${otp}</div>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 12px 0; font-size: 13px; line-height: 20px; color: #5f6368;">
                This OTP is valid for <strong>${appConfig.auth.resetPasswordExpiresIn} minutes</strong>. For your security, never share this code with anyone.
              </p>
              <p style="margin: 0; font-size: 13px; line-height: 20px; color: #5f6368;">
                If you didn't request this password reset, you can safely ignore this email.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 18px 32px; background-color: #f8f9fa; border-top: 1px solid #dadce0; text-align: center;">
              <p style="margin: 0 0 4px 0; font-size: 12px; color: #5f6368;">
                The ${appConfig.appName} Team
              </p>
              <p style="margin: 0; font-size: 11px; color: #80868b;">
                This is an automated message, please do not reply.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
    const textContent = `Hi ${user.firstName},\n\nYour One-Time Password (OTP) for ${appConfig.appName} password reset is: ${otp}\n\nThis OTP is valid for ${appConfig.auth.resetPasswordExpiresIn} minutes. Do not share this code with anyone.\n\nIf you didn't request this password reset, you can safely ignore this email.\n\nThe ${appConfig.appName} Team`;
    return await sendMail(
      user.email,
      `Your OTP for ${appConfig.appName} password reset`,
      mailContent,
      textContent,
    );
  },

  async resetPassword(input: resetPasswordInput) {
    const user = await prisma.user.findUnique({ where: { email: input.email } });

    if (!user) {
      throw new ApiError(400, "Invalid OTP");
    }

    const hashOtp = hashToken(input.otp);

    const session = await prisma.session.findFirst({
      where: {
        key: "resetPassword",
        value: hashOtp,
        userId: user.id,
      },
    });
    if (!session) {
      throw new ApiError(400, "OTP invalid");
    } else if (!session.expiredAt || session.expiredAt < new Date()) {
      throw new ApiError(400, "OTP expired");
    }

    const verify = await comparePassword(input.password, user.password ?? "");

    if (verify) {
      throw new ApiError(400, "Password have already taken, create new password");
    }

    const passwordHash = await hashPassword(input.password);
    await prisma.user.update({ data: { password: passwordHash }, where: { id: user.id } });

    await prisma.session.update({
      data: { expiredAt: new Date() },
      where: { id: session.id },
    });
  },

  async googleLogin(userId: string) {
    const user = await prisma.user.findFirst({ where: { id: userId } });
    if (!user) throw new ApiError(400, "User not found");

    if (user.status !== "ACTIVE") throw new ApiError(401, "Access denied");

    const accessToken = generateAccessToken({ userId: user.id });
    const refreshToken = generateRefreshToken({ userId: user.id });
    const refreshTokenHash = hashToken(refreshToken);
    const refreshTokenExpiry = new Date(
      Date.now() + parseInt(appConfig.auth.jwtRefreshExpiresIn) * 24 * 60 * 60 * 1000,
    );

    await prisma.refreshToken.create({
      data: { token: refreshTokenHash, userId: user.id, expiredAt: refreshTokenExpiry },
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        roleId: RoleValueMap[user.role],
        mailVerifiedAt: user.mailVerifiedAt,
        createdAt: user.createdAt,
        authProvider: user.authProvider,
        hasPassword: Boolean(user.password),
      },
      accessToken,
      refreshToken,
    };
  },
};
