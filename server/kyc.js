/** REPLACE LATER. A real provider needs the same two functions, then set KYC_PROVIDER in the environment. */
export function mockKyc() { return { name: 'mock', simulated: true, async start() { return { state: 'review' }; }, async status(user, now) { return user.kyc === 'review' && now - user.kyc_at > 6000 ? 'verified' : user.kyc; } }; }
