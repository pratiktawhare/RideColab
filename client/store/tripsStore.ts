import { create } from 'zustand';
import type { GeoResult, Trip, MatchResult } from '@/services/api';

// ─────────────────────────────────────────────────────────────
// Trips store — search state + posted trip cache + ride selection
// ─────────────────────────────────────────────────────────────

export interface SearchState {
  origin: GeoResult | null;
  destination: GeoResult | null;
}

export interface SelectedRideContext {
  match: MatchResult;
  seats: number;
  pickup: GeoResult | null;
  dropoff: GeoResult | null;
}

interface TripsStore {
  search: SearchState;
  myTrips: Trip[];
  selectedRide: SelectedRideContext | null;
  setOrigin: (origin: GeoResult | null) => void;
  setDestination: (dest: GeoResult | null) => void;
  clearSearch: () => void;
  setMyTrips: (trips: Trip[]) => void;
  prependTrip: (trip: Trip) => void;
  removeTrip: (id: string) => void;
  setSelectedRide: (ctx: SelectedRideContext | null) => void;
}

export const useTripsStore = create<TripsStore>((set) => ({
  search: { origin: null, destination: null },
  myTrips: [],
  selectedRide: null,

  setOrigin: (origin) =>
    set((s) => ({ search: { ...s.search, origin } })),

  setDestination: (destination) =>
    set((s) => ({ search: { ...s.search, destination } })),

  clearSearch: () =>
    set({ search: { origin: null, destination: null } }),

  setMyTrips: (trips) => set({ myTrips: trips }),

  prependTrip: (trip) =>
    set((s) => ({ myTrips: [trip, ...s.myTrips] })),

  removeTrip: (id) =>
    set((s) => ({ myTrips: s.myTrips.filter((t) => t.id !== id) })),

  setSelectedRide: (selectedRide) => set({ selectedRide }),
}));
