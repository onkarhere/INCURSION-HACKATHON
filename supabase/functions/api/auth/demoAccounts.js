// Synthetic demo accounts for the prototype. Used by provisioning and by the
// development-only demo sign-in route. Passwords stay in server/.env.

export const DEMO_ACCOUNTS = Object.freeze([
  {
    key: 'citizen',
    role: 'CITIZEN',
    email: 'citizen.demo@the-loop.invalid',
    name: 'Nupur Chaudhari',
    roleLabel: 'Citizen',
    description: 'File, track and verify grievances',
    passwordKey: 'DEMO_CITIZEN_PASSWORD',
  },
  {
    key: 'citizen2',
    role: 'CITIZEN',
    email: 'citizen2.demo@the-loop.invalid',
    name: 'Onkar Mukewar',
    roleLabel: 'Citizen',
    description: 'Second citizen account',
    passwordKey: 'DEMO_CITIZEN2_PASSWORD',
  },
  {
    key: 'officer',
    role: 'OFFICER',
    email: 'officer.demo@the-loop.invalid',
    name: 'Rahul Sharma',
    roleLabel: 'Officer · PMC (Roads & Posters)',
    departmentCode: 'PMC',
    department: 'Pune Municipal Corp.',
    description: 'Roads and illegal posters',
    passwordKey: 'DEMO_OFFICER_PASSWORD',
  },
  {
    key: 'officer-wsb',
    role: 'OFFICER',
    email: 'officer.wsb.demo@the-loop.invalid',
    name: 'Sneha Patil',
    roleLabel: 'Officer · WSB (Water Supply)',
    departmentCode: 'WSB',
    department: 'Water Supply Board',
    description: 'Water supply complaints',
    passwordKey: 'DEMO_WSB_OFFICER_PASSWORD',
  },
  {
    key: 'officer-msedcl',
    role: 'OFFICER',
    email: 'officer.msedcl.demo@the-loop.invalid',
    name: 'Amit Deshmukh',
    roleLabel: 'Officer · MSEDCL (Electricity)',
    departmentCode: 'MSEDCL',
    department: 'MSEDCL',
    description: 'Electricity complaints',
    passwordKey: 'DEMO_MSEDCL_OFFICER_PASSWORD',
  },
  {
    key: 'officer-swd',
    role: 'OFFICER',
    email: 'officer.swd.demo@the-loop.invalid',
    name: 'Kavita Jadhav',
    roleLabel: 'Officer · SWD (Garbage)',
    departmentCode: 'SWD',
    department: 'Solid Waste Dept.',
    description: 'Garbage complaints',
    passwordKey: 'DEMO_SWD_OFFICER_PASSWORD',
  },
  {
    key: 'officer-tp',
    role: 'OFFICER',
    email: 'officer.tp.demo@the-loop.invalid',
    name: 'Nitin Pawar',
    roleLabel: 'Officer · TP (Traffic)',
    departmentCode: 'TP',
    department: 'Traffic Police',
    description: 'Traffic complaints',
    passwordKey: 'DEMO_TP_OFFICER_PASSWORD',
  },
  {
    key: 'officer-ga',
    role: 'OFFICER',
    email: 'officer.ga.demo@the-loop.invalid',
    name: 'Meera Kulkarni',
    roleLabel: 'Officer · GA (Other)',
    departmentCode: 'GA',
    department: 'General Administration',
    description: 'Uncategorised complaints',
    passwordKey: 'DEMO_GA_OFFICER_PASSWORD',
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

const encoder = new TextEncoder()

function validDemoPassword(value) {
  if (typeof value !== 'string') return false
  const bytes = encoder.encode(value).length
  return bytes >= 12 && bytes <= 72
}

export function demoPassword(account) {
  return Deno.env.get(account.passwordKey)
}

export function configuredDemoAccounts() {
  return DEMO_ACCOUNTS.filter((account) => validDemoPassword(demoPassword(account)))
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
