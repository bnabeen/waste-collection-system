/**
 * Switches for finished features that are hidden for now.
 * Pickup schedules are built but left out of the mid-term defence. While hidden, the resident's
 * "Pickups" tab becomes a "Truck" tab that opens the live vehicle map, and Home drops the next-pickup card.
 * Set this to true to bring them back.
 */
export const SHOW_PICKUP_SCHEDULE = false;

/** Where "Where is the truck?" goes: the vehicle screen in the Pickups stack, or the Truck tab's root. */
export const TRUCK_SCREEN = SHOW_PICKUP_SCHEDULE ? '/resident/schedule/vehicle' : '/resident/schedule';
