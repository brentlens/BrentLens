import { cookies } from "next/headers";
import jwt from "jsonwebtoken";

export async function getAuthenticatedUser() {
  try {
    const token = (await cookies()).get("auth-token")?.value;

    if (!token) {
      return null;
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET!
    ) as any;

    return {
      userId: decoded.id,
      email: decoded.email,
      role: decoded.role,
      name: decoded.name,
    };
  } catch {
    return null;
  }
}