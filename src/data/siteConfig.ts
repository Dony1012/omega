import type { LucideIcon } from 'lucide-react'
import { Bitcoin, Boxes, ChartNoAxesCombined, Coins } from 'lucide-react'

export type OpportunityCategory = 'Starter package' | 'Premium package' | 'Elite package'

export interface Opportunity {
  slug: string
  name: string
  category: OpportunityCategory
  description: string
  risk: string
  icon: LucideIcon
  availability: 'not-published'
  minimum: number | null
  maximum: number | null
  duration: string | null
  terms: string
  requiredAmount: number
  benefits: string
  fees: string
  packageKey: 'starter' | 'premium' | 'elite'
}

type NavigationLink = { type: 'link'; label: string; to: string }
type NavigationGroup = { type: 'group'; label: string; children: readonly NavigationLink[] }

export const navigation: readonly (NavigationLink | NavigationGroup)[] = [
  { type: 'link', label: 'Home', to: '/' },
  {
    type: 'group',
    label: 'Explore',
    children: [
      { type: 'link', label: 'Opportunities', to: '/investment-opportunities' },
      { type: 'link', label: 'Calculator', to: '/calculator' },
    ],
  },
  {
    type: 'group',
    label: 'Company',
    children: [
      { type: 'link', label: 'About Us', to: '/about' },
      { type: 'link', label: 'How It Works', to: '/how-it-works' },
      { type: 'link', label: 'Referral Program', to: '/referral-program' },
    ],
  },
  {
    type: 'group',
    label: 'Support',
    children: [
      { type: 'link', label: 'Frequently Asked Questions', to: '/faq' },
      { type: 'link', label: 'Contact & Support', to: '/contact' },
    ],
  },
]

export const opportunityCategories: Opportunity[] = [
  {
    slug: 'starter',
    name: 'Starter',
    category: 'Starter package',
    description: 'A fixed $20 participation package. Benefits, fees, and launch terms require owner approval.',
    risk: 'Investment risk disclosure required',
    icon: Coins,
    availability: 'not-published',
    minimum: 20,
    maximum: 20,
    duration: '14-day existing platform lock',
    terms: 'No investment return, insurance, guaranteed benefit, or payment service is currently published.',
    requiredAmount: 20,
    benefits: 'Owner approval required. No investment benefit is currently published.',
    fees: 'Owner approval required.',
    packageKey: 'starter',
  },
  {
    slug: 'premium',
    name: 'Premium',
    category: 'Premium package',
    description: 'A fixed $100 participation package. Benefits, fees, and launch terms require owner approval.',
    risk: 'Investment risk disclosure required',
    icon: ChartNoAxesCombined,
    availability: 'not-published',
    minimum: 100,
    maximum: 100,
    duration: '14-day existing platform lock',
    terms: 'No investment return, insurance, guaranteed benefit, or payment service is currently published.',
    requiredAmount: 100,
    benefits: 'Owner approval required. No investment benefit is currently published.',
    fees: 'Owner approval required.',
    packageKey: 'premium',
  },
  {
    slug: 'elite',
    name: 'Elite',
    category: 'Elite package',
    description: 'A fixed $500 participation package. Benefits, fees, and launch terms require owner approval.',
    risk: 'Investment risk disclosure required',
    icon: Boxes,
    availability: 'not-published',
    minimum: 500,
    maximum: 500,
    duration: '14-day existing platform lock',
    terms: 'No investment return, insurance, guaranteed benefit, or payment service is currently published.',
    requiredAmount: 500,
    benefits: 'Owner approval required. No investment benefit is currently published.',
    fees: 'Owner approval required.',
    packageKey: 'elite',
  },
]

export const opportunityFilters = ['All packages', 'Starter package', 'Premium package', 'Elite package'] as const

export const platformFacts = [
  { label: 'Platform users', value: 'Not published', icon: Coins, note: 'Verified figures will be shown when available.' },
  { label: 'Transaction volume', value: 'Not published', icon: ChartNoAxesCombined, note: 'No verified transaction data is connected.' },
  { label: 'Supported assets', value: 'None enabled', icon: Bitcoin, note: 'Provider integrations are not active.' },
  { label: 'Available opportunities', value: 'None published', icon: Boxes, note: 'No investment products are currently available.' },
]

export const potentialAssets = [
  { symbol: 'BTC', name: 'Bitcoin' },
  { symbol: 'ETH', name: 'Ethereum' },
  { symbol: 'USDT', name: 'Tether USD' },
  { symbol: 'USDC', name: 'USD Coin' },
  { symbol: 'BNB', name: 'BNB' },
]

export const calculatorConfig = {
  minimumPrincipal: 1,
  maximumPrincipal: 10_000_000,
  minimumAssumptionPercent: -100,
  maximumAssumptionPercent: 100,
  minimumYears: 1,
  maximumYears: 30,
  defaultPrincipal: 1_000,
  defaultAssumptionPercent: 0,
  defaultYears: 3,
}

export const referralConfig = {
  enabled: false,
  rewardDescription: 'No referral reward or eligibility terms have been published.',
  rewardAmount: null as number | null,
}

export const contactConfig = {
  email: null as string | null,
  socials: [] as { label: string; href: string }[],
  formsConnected: false,
}

export const legalConfig = {
  reviewed: false,
  reviewNote: 'Draft structure only. This page must be reviewed and finalized by qualified legal and compliance advisers before publication.',
}
