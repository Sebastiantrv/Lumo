import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

/** Segunda barrera además del middleware: cada ruta /api/admin verifica sola. */
export async function isAdmin(req: NextRequest): Promise<boolean> {
  const token = await getToken({ req });
  return token?.role === "admin";
}
