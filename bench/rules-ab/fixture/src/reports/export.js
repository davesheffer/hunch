import { writeFileSync } from "node:fs";

export function exportCustomers(customers, path) {
  writeFileSync(path, JSON.stringify(customers, null, 2));
}
