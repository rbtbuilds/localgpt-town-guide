import { ImageResponse } from "next/og";

export const runtime = "edge";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/**
 * Favicon: chalk circle, harbour-navy italic 'W' in a serif face.
 * 64x64 PNG generated at request time by next/og. Browsers downscale to
 * 32x32 / 16x16 just fine; rendering large keeps the curve crisp.
 */
export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#F8F5EE",
          color: "#0E2A4E",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "50%",
          fontFamily: "Georgia, serif",
          fontStyle: "italic",
          fontWeight: 600,
          fontSize: 44,
          letterSpacing: -2,
        }}
      >
        w
      </div>
    ),
    size,
  );
}
