export function jobCode(id: string) {
  return "KG-" + (/^c[a-z0-9]{24}$/.test(id) ? id.slice(-8).toUpperCase() : id)
}
export function minskDate(value: string | Date) {
  return new Date(value).toLocaleString("ru-RU", {
    timeZone: "Europe/Minsk", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }) + " Минск"
}
export function jobLabel(id: string, createdAt?: string | Date) {
  return jobCode(id) + (createdAt ? " · " + minskDate(createdAt) : "")
}
