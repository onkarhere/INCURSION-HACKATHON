// Synthetic demo accounts for the prototype. Used by provisioning and by the
// development-only demo sign-in route. Passwords stay in server/.env.

export const DEMO_ACCOUNTS = Object.freeze([
  {
    key: 'citizen',
    role: 'CITIZEN',
    email: 'citizen.demo@the-loop.invalid',
    name: 'Priya Nair',
    roleLabel: 'Citizen',
    description: 'File, track and verify grievances',
    passwordKey: 'DEMO_CITIZEN_PASSWORD',
  },
  {
    key: 'citizen2',
    role: 'CITIZEN',
    email: 'citizen2.demo@the-loop.invalid',
    name: 'Rohan Deshmukh',
    roleLabel: 'Citizen',
    description: 'Second citizen account',
    passwordKey: 'DEMO_CITIZEN2_PASSWORD',
  },
  {
    key: 'officer',
    role: 'OFFICER',
    email: 'officer.demo@the-loop.invalid',
    name: 'Rahul Sharma',
    roleLabel: 'Officer · PMC',
    departmentCode: 'PMC',
    department: 'Pune Municipal Corp.',
    description: 'PMC officer workspace',
    passwordKey: 'DEMO_OFFICER_PASSWORD',
  },
  {
    key: 'officer-msedcl',
    role: 'OFFICER',
    email: 'officer.msedcl.demo@the-loop.invalid',
    name: 'Amit Deshmukh',
    roleLabel: 'Officer · MSEDCL',
    departmentCode: 'MSEDCL',
    department: 'MSEDCL',
    description: 'MSEDCL officer workspace',
    passwordKey: 'DEMO_MSEDCL_OFFICER_PASSWORD',
  },
  {
    key: 'assigner',
    role: 'ASSIGNER',
    email: 'assigner.demo@the-loop.invalid',
    name: 'Assignment Desk',
    roleLabel: 'Assigner',
    description: 'Assign cases and check escalations',
    passwordKey: 'DEMO_ASSIGNER_PASSWORD',
  },
  {
    key: 'oversight',
    role: 'OVERSIGHT',
    email: 'oversight.demo@the-loop.invalid',
    name: 'Oversight Team',
    roleLabel: 'Oversight',
    description: 'Performance and audit view',
    passwordKey: 'DEMO_OVERSIGHT_PASSWORD',
  },
])

function validDemoPassword(value) {
  if (typeof value !== 'string') return false
  const bytes = Buffer.byteLength(value, 'utf8')
  return bytes >= 12 && bytes <= 72
}

export function configuredDemoAccounts() {
  return DEMO_ACCOUNTS.filter((account) => validDemoPassword(process.env[account.passwordKey]))
}

export function publicDemoAccount(account) {
  return {
    key: account.key,
    role: account.role,
    email: account.email,
    name: account.name,
    roleLabel: account.roleLabel,
    description: account.description,
    department: account.department || null,
  }
}
