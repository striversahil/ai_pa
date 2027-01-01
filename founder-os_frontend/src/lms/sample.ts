// src/lms/sample.ts — starter JSON v2 download and module template for root.
// schemaVersion 2: course-level sections -> N modules -> chapters -> cards.
export const LMS_SAMPLE_COURSE = {
  schemaVersion: 2,
  title: 'Sales Academy — Starter Course',
  description: 'A multi-module curriculum showing cards, conversations, coaching notes, resources and assessments.',
  sections: [
    {
      id: 'sec-foundations',
      title: 'Sales Foundations',
      description: 'Core habits for every customer conversation.',
      accent: 'indigo',
      estimatedMinutes: 30,
      modules: [
        {
          id: 'mod-discovery',
          title: 'Discovery Conversations',
          description: 'Ask better questions before pitching.',
          accent: 'indigo',
          estimatedMinutes: 12,
          quiz: {
            requiredForCompletion: false,
            questions: [
              {
                id: 'q-mod-discovery-1',
                type: 'single_choice',
                prompt: 'What should you understand before presenting a solution?',
                options: [
                  { id: 'a', label: 'The customer’s real requirement and constraint' },
                  { id: 'b', label: 'Only the product price' },
                ],
                correctOptionIds: ['a'],
                explanation: 'Discovery comes before pitching. Understand the requirement and the constraint first.',
                points: 1,
              },
              {
                id: 'q-mod-discovery-2',
                type: 'numeric',
                prompt: 'A line targets 12 tonnes per hour. What hourly output should you confirm?',
                correctValue: 12,
                tolerance: 0.5,
                unit: 't/h',
                explanation: 'Confirm the target output before suggesting a machine.',
                points: 2,
              },
            ],
          },
          chapters: [
            {
              id: 'ch-questions',
              title: 'Ask before you pitch',
              description: 'Discovery conversation patterns.',
              cards: [
                {
                  id: 'card-discovery-1',
                  title: 'The first discovery question',
                  eyebrow: 'Core concept',
                  description: 'Start with the **outcome**, not the product.\n\nA good first question helps the customer describe what a successful purchase looks like.',
                  conversation: [
                    { role: 'customer', name: 'Buyer', text: 'We are looking for a plansifter for our new line.' },
                    { role: 'agent', name: 'Sales', text: 'Happy to help. What output and product quality are you targeting with the new line?' },
                    { role: 'customer', name: 'Buyer', text: 'We want better extraction without slowing the line.' },
                  ],
                  output: 'Ask about the **outcome and constraint** before naming a product. It opens the right specification conversation.',
                  expectedCapture: 'Required output, product quality and line constraint.',
                  rule: 'Never quote a price before understanding the specification.',
                  estimatedMinutes: 4,
                  resources: [{
                    kind: 'link', label: 'Discovery checklist',
                    url: 'https://example.com/discovery', description: 'Example external resource',
                  }],
                  questions: [{
                    id: 'q-card-discovery-1',
                    type: 'single_choice',
                    prompt: 'Which opening question is strongest?',
                    options: [
                      { id: 'a', label: 'What output and quality are you targeting?' },
                      { id: 'b', label: 'Do you want our best price?' },
                    ],
                    correctOptionIds: ['a'],
                    explanation: 'Outcome-first questions uncover the real requirement.',
                    requiredForCompletion: true,
                    points: 1,
                  }],
                },
              ],
            },
          ],
        },
        {
          id: 'mod-objections',
          title: 'Handling Price Objections',
          description: 'Move price conversations to value and specification.',
          accent: 'violet',
          estimatedMinutes: 8,
          quiz: {
            requiredForCompletion: false,
            questions: [{
              id: 'q-mod-objections-1',
              type: 'true_false',
              prompt: 'It is safe to discount before comparing the specification.',
              correctOptionIds: ['false'],
              explanation: 'Compare scope and specification first; never discount blindly.',
              points: 1,
            }],
          },
          chapters: [{
            id: 'ch-price',
            title: 'Price is high',
            cards: [{
              id: 'card-price-1',
              title: 'Acknowledge before comparing',
              eyebrow: 'Conversation practice',
              description: 'Acknowledge the concern, then move the conversation to value and specification.',
              conversation: [
                { role: 'customer', name: 'Buyer', text: 'Your price is higher than the other quote.' },
                { role: 'agent', name: 'Sales', text: 'I understand. Let us compare what is included — the specification and after-sales support are different.' },
              ],
              output: '**Acknowledge → clarify scope → compare specifics.** Never discount before comparing the specification.',
              expectedCapture: 'Competitor quote scope and missing specification details.',
              rule: 'Never discount before comparing the specification.',
              estimatedMinutes: 4,
              questions: [{
                id: 'q-card-price-1',
                type: 'short_text',
                prompt: 'Name the first step when a customer says the price is high.',
                acceptedAnswers: ['acknowledge', 'acknowledge the concern'],
                explanation: 'Acknowledge the concern first, then compare scope.',
                requiredForCompletion: true,
                points: 1,
              }],
            }],
          }],
        },
      ],
    },
  ],
};

export const LMS_MODULE_TEMPLATE = {
  id: 'mod-new-module',
  title: 'New module',
  description: 'Describe what this module teaches.',
  accent: 'indigo',
  estimatedMinutes: 10,
  quiz: {
    requiredForCompletion: false,
    questions: [{
      id: 'q-mod-new-module-1',
      type: 'single_choice',
      prompt: 'Sample module quiz question?',
      options: [{ id: 'a', label: 'Correct option' }, { id: 'b', label: 'Other option' }],
      correctOptionIds: ['a'],
      explanation: 'Explain why the answer is correct.',
      points: 1,
    }],
  },
  chapters: [{
    id: 'ch-new-module-1',
    title: 'Chapter 1',
    cards: [{
      id: 'card-new-module-1',
      title: 'First card',
      description: 'Write the card explanation in markdown.',
      conversation: [
        { role: 'customer', name: 'Buyer', text: 'Customer question or concern.' },
        { role: 'agent', name: 'Sales', text: 'How the sales agent should respond.' },
      ],
      output: 'Key takeaway for this card.',
      expectedCapture: 'What the learner should capture in CRM.',
      rule: 'Optional rule or caution.',
      estimatedMinutes: 4,
      questions: [{
        id: 'q-card-new-module-1',
        type: 'single_choice',
        prompt: 'Check your understanding?',
        options: [{ id: 'a', label: 'Correct option' }, { id: 'b', label: 'Other option' }],
        correctOptionIds: ['a'],
        explanation: 'Short explanation.',
        requiredForCompletion: true,
        points: 1,
      }],
    }],
  }],
};
