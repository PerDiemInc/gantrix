import type { Blueprint } from './types.ts';

export const blueprints: Blueprint[] = [
  {
    name: 'startup-idea-validation',
    purpose:
      'Test whether a startup idea is worth building before any code: find the riskiest assumptions and the cheapest experiments that could kill the idea.',
    outputs:
      'startup/validation.md: the idea in one sentence, assumptions ranked by risk, experiments with a pass/fail bar, and a go / pivot / stop recommendation.',
    scenarios: [
      {
        id: 'gift-cards',
        prompt:
          'Validate this idea: an app that lets independent coffee shops sell digital gift cards.',
        mustInclude: ['assumption', 'experiment', 'interview'],
      },
      {
        id: 'vague',
        prompt: 'I want to build something with AI for lawyers. Is it a good idea?',
        mustInclude: ['assumption', 'customer', 'riskiest'],
      },
    ],
  },
  {
    name: 'startup-market-research',
    purpose:
      'Size the market bottom-up, name the real competitors and their gaps, and find the segment to start with.',
    outputs:
      'startup/market.md: target segment, bottom-up market size with the arithmetic, competitor table, gaps, and the beachhead segment.',
    scenarios: [
      {
        id: 'invoice-tool',
        prompt:
          'Research the market for invoicing software aimed at freelance designers in the US.',
        mustInclude: ['competitor', 'bottom-up', 'segment'],
      },
      {
        id: 'fitness',
        prompt:
          'Research the market for a corporate wellness app for companies of 50 to 200 people.',
        mustInclude: ['competitor', 'bottom-up', 'beachhead'],
      },
    ],
  },
  {
    name: 'startup-customer-interviews',
    purpose:
      'Plan and run customer discovery interviews that surface real past behavior instead of polite opinions, then synthesize the findings.',
    outputs:
      'startup/interviews.md: who to interview and how to find them, a question script about past behavior, rules to avoid leading questions, and a synthesis template.',
    scenarios: [
      {
        id: 'script',
        prompt:
          'Write an interview script to learn how restaurant owners handle online ordering today.',
        mustInclude: ['last time', 'script', 'synthesis'],
      },
      {
        id: 'bad-questions',
        prompt:
          'My questions are "Would you use an app that does X?" and "Would you pay $20 a month?". Fix my approach.',
        mustInclude: ['leading', 'past', 'commitment'],
      },
    ],
  },
  {
    name: 'startup-mvp-scoping',
    purpose:
      'Cut an idea down to the smallest product that tests the core bet, with a build order, a time box and a clear definition of done.',
    outputs:
      'startup/mvp.md: the one core bet, must-have vs later list, build order with time estimates, what is faked by hand, and launch criteria.',
    scenarios: [
      {
        id: 'marketplace',
        prompt:
          'Scope an MVP for a marketplace connecting dog walkers with busy owners. We have two engineers and six weeks.',
        mustInclude: ['must-have', 'later', 'week'],
      },
      {
        id: 'feature-creep',
        prompt: 'Our MVP list has 34 features. Help me cut it down.',
        mustInclude: ['core bet', 'cut', 'manual'],
      },
    ],
  },
  {
    name: 'startup-pricing-strategy',
    purpose:
      'Choose a pricing model and price points for a new product using value, costs and willingness to pay, and plan how to test them.',
    outputs:
      'startup/pricing.md: value metric, pricing model, tiers with prices and reasoning, unit economics check, and a price test plan.',
    scenarios: [
      {
        id: 'saas',
        prompt:
          'Set pricing for a SaaS that automates payroll for companies with 5 to 50 employees.',
        mustInclude: ['value metric', 'tier', 'margin'],
      },
      {
        id: 'too-cheap',
        prompt: 'We charge $5 a month and nobody complains. Should we raise the price?',
        mustInclude: ['test', 'willingness to pay', 'churn'],
      },
    ],
  },
  {
    name: 'startup-landing-page',
    purpose:
      'Write landing page copy that explains the product in five seconds and turns a visitor into a signup, with sections and headline options.',
    outputs:
      'startup/landing-page.md: three headline options, subheadline, section-by-section copy, one call to action, and the proof to collect.',
    scenarios: [
      {
        id: 'scheduler',
        prompt:
          'Write the landing page for a scheduling tool that lets dentists fill cancelled appointments automatically.',
        mustInclude: ['headline', 'call to action', 'proof'],
      },
      {
        id: 'no-info',
        prompt: 'Write me a landing page.',
        mustInclude: ['assumption', 'headline', 'audience'],
      },
    ],
  },
  {
    name: 'startup-go-to-market',
    purpose:
      'Plan how the first 100 customers will be found: pick one or two channels, write the outreach, and set weekly numbers to hit.',
    outputs:
      'startup/go-to-market.md: ideal customer profile, chosen channels and why, outreach message drafts, weekly funnel targets, and what to measure.',
    scenarios: [
      {
        id: 'b2b',
        prompt:
          'Plan the go-to-market for an inventory tool for independent bike shops. No budget, one founder.',
        mustInclude: ['channel', 'outreach', 'weekly'],
      },
      {
        id: 'b2c',
        prompt:
          'Plan how to get the first 1000 users for a language learning app for busy parents.',
        mustInclude: ['channel', 'funnel', 'retention'],
      },
    ],
  },
  {
    name: 'startup-pitch-deck',
    purpose:
      'Build a seed-stage pitch deck outline and the story behind it: problem, solution, traction, market, model, team and the ask.',
    outputs:
      'startup/pitch-deck.md: slide by slide outline with the one message and the evidence per slide, the ask with use of funds, and likely investor questions.',
    scenarios: [
      {
        id: 'seed',
        prompt:
          'Build a seed pitch deck for a startup with $8k monthly revenue growing 15% a month, selling HR software to small clinics.',
        mustInclude: ['problem', 'traction', 'the ask'],
      },
      {
        id: 'prelaunch',
        prompt: 'We have no revenue yet, only 40 people on a waitlist. How do we pitch pre-seed?',
        mustInclude: ['waitlist', 'milestone', 'use of funds'],
      },
    ],
  },
  {
    name: 'startup-financial-model',
    purpose:
      'Build a simple monthly financial model for an early startup: revenue, costs, burn, runway and the milestones the next raise must reach.',
    outputs:
      'startup/financial-model.md: assumptions table, 18 month projection table, burn and runway, break-even point, and sensitivity of the two riskiest assumptions.',
    scenarios: [
      {
        id: 'saas-model',
        prompt:
          'Model the first 18 months: $20k in the bank, $15k raised soon, 3 people, product at $49 a month, 20 customers now growing 10% a month.',
        mustInclude: ['runway', 'burn', 'assumption'],
      },
      {
        id: 'raise',
        prompt: 'How much should we raise? We burn $30k a month and have $90k left.',
        mustInclude: ['months', 'milestone', 'runway'],
      },
    ],
  },
  {
    name: 'startup-first-hires',
    purpose:
      'Decide who to hire first, write the role, run a fair interview process and structure early equity and offers.',
    outputs:
      'startup/first-hires.md: hiring order with reasons, role scorecard, interview plan with a work sample, and offer and equity guidance.',
    scenarios: [
      {
        id: 'first-engineer',
        prompt:
          'We are two non-technical founders with seed money. Plan our first engineering hire.',
        mustInclude: ['scorecard', 'work sample', 'equity'],
      },
      {
        id: 'order',
        prompt:
          'We can afford three hires this year: sales, support, engineering or design. In what order?',
        mustInclude: ['order', 'bottleneck', 'because'],
      },
    ],
  },
];

export function findBlueprints(names: string[]): Blueprint[] {
  if (names.length === 0) return blueprints;
  return names.map((name) => {
    const found = blueprints.find((b) => b.name === name || b.name === `startup-${name}`);
    if (!found) throw new Error(`Unknown skill "${name}". Run with --list to see the names.`);
    return found;
  });
}
