import { getDistance } from "geolib";
import { Address } from "../alayacare/types.js";

export interface GeoPoint {
  latitude: number;
  longitude: number;
  label: string;
  id: number;
}

export function addressToGeoPoint(
  address: Address | undefined,
  id: number,
  label: string
): GeoPoint | null {
  if (!address?.latitude || !address?.longitude) return null;
  return { latitude: address.latitude, longitude: address.longitude, id, label };
}

export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  return (
    getDistance(
      { latitude: a.latitude, longitude: a.longitude },
      { latitude: b.latitude, longitude: b.longitude }
    ) / 1000
  );
}

export function sortByDistance(
  origin: GeoPoint,
  targets: GeoPoint[]
): Array<GeoPoint & { distance_km: number }> {
  return targets
    .map((t) => ({ ...t, distance_km: Math.round(distanceKm(origin, t) * 10) / 10 }))
    .sort((a, b) => a.distance_km - b.distance_km);
}
