import { z } from "zod";
import { signInEmployee } from "@/lib/employee-sessions";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const input = z
      .object({
        email: z.string().email(),
        password: z.string().min(1).max(200),
        refresh: z.boolean().optional(),
      })
      .parse(await request.json());
    const result = await signInEmployee(
      input.email,
      input.password,
      input.refresh === true,
    );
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
