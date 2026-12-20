/**
 * Mock data that mirrors the Figma copy. It stands in for the API until Stage 2/6;
 * the shapes are deliberately small and will be replaced by the real API types.
 */

export type Role = 'resident' | 'collector';


export const RESIDENT = { name: 'Resident account', ward: 'Ward A', address: 'Ward A · Sample neighborhood' };

export const WARDS = ['Ward A', 'Ward B', 'Ward C', 'Ward D'];
