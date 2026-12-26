/**
 * Switches that show or hide finished features.
 * Pickup schedules: false turns the resident's "Pickups" tab into a "Truck" tab that opens the live
 * vehicle map, and drops the next-pickup card from Home. Keep it the same as admin-portal/src/features.ts.
 */
export const SHOW_PICKUP_SCHEDULE: boolean = true;

/** Where "Where is the truck?" goes: the vehicle screen in the Pickups stack, or the Truck tab's root. */
export const TRUCK_SCREEN = SHOW_PICKUP_SCHEDULE ? '/resident/schedule/vehicle' : '/resident/schedule';
