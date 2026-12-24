let fixed = null;

export function now() {
  return fixed ?? new Date();
}

export function setNow(date) {
  fixed = date;
}
