import { z } from "zod";
import { authenticateEmployee } from "@/lib/employee-mobile-auth";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const input = z
      .object({
        email: z.string().email(),
        password: z.string().min(1).max(200),
      })
      .parse(await request.json());
    const result = await authenticateEmployee(input.email, input.password);
    return result
      ? Response.json(result)
      : Response.json(
          { error: "Invalid employee credentials" },
          { status: 401 },
        );
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
}
