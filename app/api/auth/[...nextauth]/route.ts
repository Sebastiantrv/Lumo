import NextAuth from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { checkRateLimit } from "@/lib/rate-limit";

const handler = NextAuth({
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Contraseña", type: "password" },
      },
      async authorize(credentials, req) {
        const ip = req?.headers?.["x-forwarded-for"] ?? "unknown";
        if (!checkRateLimit(`login:${ip}`, 10, 15 * 60_000)) return null;
        if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) return null;
        if (
          credentials?.email === process.env.ADMIN_EMAIL &&
          credentials?.password === process.env.ADMIN_PASSWORD
        ) {
          return { id: "1", email: process.env.ADMIN_EMAIL, name: "Admin" };
        }
        return null;
      },
    }),
  ],
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) token.role = "admin";
      return token;
    },
    async session({ session, token }) {
      if (session.user) (session.user as any).role = token.role;
      return session;
    },
  },
});

export { handler as GET, handler as POST };
