export function confirmedDeletion(body, userId) {
  return Boolean(userId) && body?.accountId === userId &&
    typeof body.confirmation === "string" && body.confirmation.trim().toUpperCase() === "DELETE";
}
