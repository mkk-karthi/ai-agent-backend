import bcrypt from "bcrypt";
import { appConfig } from "../config/app.config";

export const hashPassword = (password: string): Promise<string> => {
  return bcrypt.hash(password, appConfig.auth.bcryptSaltRounds);
};

export const comparePassword = (password: string, passwordHash: string): Promise<boolean> => {
  return bcrypt.compare(password, passwordHash);
};
