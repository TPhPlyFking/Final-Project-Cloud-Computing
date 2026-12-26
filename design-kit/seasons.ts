// Chọn mùa theo tháng và bảng màu của từng mùa. Không đụng tới DOM nên chạy và test được ở mọi nơi.
export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];
export type SeasonChoice = "auto" | Season;

/** Bảng tháng của từng mùa: muốn đổi thì chỉ sửa ở đây. */
export const SEASON_MONTHS: Record<Season, readonly number[]> = {
  spring: [2, 3, 4],
  summer: [5, 6, 7],
  autumn: [8, 9, 10],
  winter: [11, 12, 1],
};
/** Đồ Giáng Sinh hiện thêm trong khoảng ngày này (tính cả hai đầu). */
export const CHRISTMAS = { month: 12, from: 15, to: 31 } as const;

export const SEASON_NAMES: Record<Season, string> = { spring: "Xuân", summer: "Hạ", autumn: "Thu", winter: "Đông" };

/** Theo giờ của máy người dùng. */
export function seasonOf(date: Date): Season {
  const month = date.getMonth() + 1;
  return SEASONS.find((s) => SEASON_MONTHS[s].includes(month)) ?? "winter";
}

export function isChristmas(date: Date): boolean {
  return date.getMonth() + 1 === CHRISTMAS.month && date.getDate() >= CHRISTMAS.from && date.getDate() <= CHRISTMAS.to;
}

export type Shape = "petal" | "blossom" | "leaf" | "firefly" | "snow";
export interface Particle {
  shape: Shape;
  color: string;
}
export type Theme = "light" | "dark";

/**
 * Các loại hạt của từng mùa. Nền sáng dùng màu nhạt để chữ nằm trên hạt vẫn đạt tương phản AA;
 * nền tối dùng màu rõ hơn, nên app phải lót nền cho chữ. Mảng rỗng = không có hạt.
 */
export const PARTICLES: Record<Season, Record<Theme, readonly Particle[]>> = {
  spring: {
    light: [{ shape: "petal", color: "#f8d0da" }, { shape: "petal", color: "#fbd9e0" }, { shape: "blossom", color: "#f7dc8c" }],
    dark: [{ shape: "petal", color: "#d98aa0" }, { shape: "petal", color: "#e8a9ba" }, { shape: "blossom", color: "#e3bd55" }],
  },
  summer: {
    light: [{ shape: "leaf", color: "#c4e4ae" }, { shape: "leaf", color: "#d3e8a0" }],
    dark: [{ shape: "firefly", color: "#f3e58a" }],
  },
  autumn: {
    light: [{ shape: "leaf", color: "#f6d794" }, { shape: "leaf", color: "#f7d5b6" }],
    dark: [{ shape: "leaf", color: "#d99a3d" }, { shape: "leaf", color: "#c8703a" }],
  },
  winter: { light: [], dark: [{ shape: "snow", color: "#ebf4ff" }] },
};
/** Nắng nhẹ ở góc trên, chỉ có vào mùa hạ ở nền sáng. */
export const SUNLIGHT = "#fff0b5";
