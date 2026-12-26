/** The only place that says what a role may do. The browser gets a copy to grey out buttons, but the server decides. */
export const ROLES = {
  firm: { 'Firm owner': ['approve', 'stop', 'ask', 'brand', 'bill', 'view'], 'Risk and compliance': ['approve', 'stop', 'view'], Operations: ['ask', 'stop', 'brand', 'view'], Support: ['support'], Finance: ['bill'] },
  platform: { 'Platform owner': ['approve', 'ask', 'stop', 'view'], Compliance: ['approve', 'view'], 'Independent reviewer': ['approve', 'view'], 'Research lead': ['ask', 'view'], Onboarding: ['ask', 'view'], Viewer: ['view'] },
  ops: { 'Operations lead': ['approve', 'stop', 'ask', 'view'], 'On call': ['stop', 'ask', 'view'], Viewer: ['view'] },
};
export const OWNER = { firm: 'Firm owner', platform: 'Platform owner', ops: 'Operations lead' };
