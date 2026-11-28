import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { Strategy as GitHubStrategy, type Profile as GitHubProfile } from "passport-github2";
import { env } from "./env";
import { prisma } from "./prisma";
import { AuthProvider, Role, UserStatus } from "@prisma/client";

async function findOrCreateOAuthUser(params: {
  email: string;
  firstName: string;
  lastName: string | null;
  provider: AuthProvider;
}) {
  let user = await prisma.user.findUnique({ where: { email: params.email } });

  if (user) {
    if (!user.mailVerifiedAt) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          authProvider: params.provider,
          mailVerifiedAt: new Date(),
        },
      });
    }
    return user;
  }

  return await prisma.user.create({
    data: {
      email: params.email,
      firstName: params.firstName,
      lastName: params.lastName,
      authProvider: params.provider,
      mailVerifiedAt: new Date(),
      role: Role.USER,
      status: UserStatus.ACTIVE,
    },
  });
}

passport.use(
  new GoogleStrategy(
    {
      clientID: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      callbackURL: env.GOOGLE_CALLBACK_URL,
    },
    async (_accessToken, _refreshToken, profile, done) => {
      try {
        const email = profile.emails?.[0]?.value?.toLowerCase();
        if (!email) {
          return done(new Error("No email returned from Google"), false);
        }

        const user = await findOrCreateOAuthUser({
          email,
          firstName: profile.name?.givenName ?? profile.displayName.split(" ")[0] ?? "User",
          lastName: profile.name?.familyName ?? null,
          provider: AuthProvider.GOOGLE,
        });

        return done(null, user);
      } catch (err) {
        return done(err as Error, false);
      }
    },
  ),
);

if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
  passport.use(
    new GitHubStrategy(
      {
        clientID: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        callbackURL: env.GITHUB_CALLBACK_URL,
        scope: ["user:email"],
      },
      async (
        _accessToken: string,
        _refreshToken: string,
        profile: GitHubProfile,
        done: (err: Error | null, user?: unknown) => void,
      ) => {
        try {
          const email = profile.emails?.[0]?.value?.toLowerCase();
          if (!email) {
            return done(new Error("No verified email returned from GitHub"));
          }

          const displayParts = (profile.displayName || profile.username || "User")
            .trim()
            .split(/\s+/);
          const firstName = displayParts[0] || "User";
          const lastName = displayParts.length > 1 ? displayParts.slice(1).join(" ") : null;

          const user = await findOrCreateOAuthUser({
            email,
            firstName,
            lastName,
            provider: AuthProvider.GITHUB,
          });

          return done(null, user);
        } catch (err) {
          return done(err as Error);
        }
      },
    ),
  );
}

export default passport;
