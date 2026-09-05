"use server";

import { revalidatePath } from "next/cache";

import { saveStaffUsers } from "@/lib/users-admin";

export async function saveStaffUsersAction(users: unknown) {
  const result = await saveStaffUsers(users);
  // The layout, not the page: the sidebar shows the signed-in user's role, and
  // an admin who has just demoted themselves should see that immediately.
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

