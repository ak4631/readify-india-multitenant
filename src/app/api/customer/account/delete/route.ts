import { requireCustomer, apiFailure } from "@/lib/customer-api";
import { CustomerAuthError } from "@/lib/customer-auth";
import {
  deleteAccountInput,
  deleteCustomerAccount,
} from "@/lib/customer-account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function POST(request: Request) {
  try {
    const customer = await requireCustomer(request);
    const input = deleteAccountInput.parse(await request.json());
    return Response.json(await deleteCustomerAccount(customer.id, input), {
      headers,
    });
  } catch (error) {
    if (error instanceof CustomerAuthError)
      return Response.json(
        { error: error.message },
        { status: error.status, headers },
      );
    return apiFailure(error);
  }
}
