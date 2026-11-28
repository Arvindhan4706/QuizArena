export type Question = {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  hints: string[];
  timeLimit: number;
};

export type Quiz = {
  id: string;
  title: string;
  description: string;
  category: string;
  subject: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  questions: Question[];
  plays: number;
  creator: string;
  featured?: boolean;
};

export type Mode = 'speed' | 'mystery' | 'survival' | 'team';

export const modes: { id: Mode; name: string; subtitle: string; icon: string; color: string }[] = [
  { id: 'speed', name: 'Speed Rush', subtitle: 'Beat the clock', icon: '⚡', color: 'lime' },
  { id: 'mystery', name: 'Mystery Quest', subtitle: 'Crack the clues', icon: '🔎', color: 'violet' },
  { id: 'survival', name: 'Survival Arena', subtitle: 'Stay in the game', icon: '🛡️', color: 'coral' },
  { id: 'team', name: 'Team Clash', subtitle: 'Win as one', icon: '⚔️', color: 'blue' },
];

export const featuredQuizzes: Quiz[] = [
  {
    id: 'space-lab', title: 'Space Lab: The Solar System', description: 'A fast trip from the Sun to the edge of our cosmic neighborhood.', category: 'SCIENCE', subject: 'Science', difficulty: 'Easy', plays: 12840, creator: 'Orbit Club', featured: true,
    questions: [
      { id: 'sl-1', prompt: 'Which planet is known as the Red Planet?', options: ['Venus', 'Mars', 'Jupiter', 'Mercury'], correctIndex: 1, explanation: 'Iron-rich dust gives Mars its rusty red appearance.', hints: ['It is our neighboring planet.'], timeLimit: 18 },
      { id: 'sl-2', prompt: 'Which planet has the most visible rings?', options: ['Saturn', 'Neptune', 'Earth', 'Uranus'], correctIndex: 0, explanation: 'Saturn’s bright rings are made mostly of ice and rock.', hints: ['It is the sixth planet from the Sun.'], timeLimit: 18 },
      { id: 'sl-3', prompt: 'What is the largest planet in our solar system?', options: ['Earth', 'Jupiter', 'Saturn', 'Neptune'], correctIndex: 1, explanation: 'Jupiter is so massive that all the other planets could fit inside it.', hints: ['It has a famous Great Red Spot.'], timeLimit: 18 },
      { id: 'sl-4', prompt: 'Which star sits at the center of our solar system?', options: ['Sirius', 'Polaris', 'The Sun', 'Vega'], correctIndex: 2, explanation: 'Every planet in our solar system orbits the Sun.', hints: ['Look up on a clear day.'], timeLimit: 18 },
      { id: 'sl-5', prompt: 'How many planets orbit the Sun?', options: ['7', '8', '9', '10'], correctIndex: 1, explanation: 'There are eight recognized planets in our solar system.', hints: ['Earth is one of them.'], timeLimit: 18 },
    ],
  },
  {
    id: 'chennai-coded', title: 'Chennai: City of Stories', description: 'Food, film, landmarks and little local details.', category: 'CULTURE', subject: 'Culture', difficulty: 'Medium', plays: 8640, creator: 'Madras Minute', featured: true,
    questions: [
      { id: 'cc-1', prompt: 'Which beach is one of Chennai’s best-known landmarks?', options: ['Marina Beach', 'Juhu Beach', 'Baga Beach', 'Kovalam Beach'], correctIndex: 0, explanation: 'Marina Beach runs along the Bay of Bengal in Chennai.', hints: ['It is one of the longest urban beaches in India.'], timeLimit: 20 },
      { id: 'cc-2', prompt: 'Which classical dance form is closely associated with Tamil Nadu?', options: ['Kathak', 'Bharatanatyam', 'Odissi', 'Manipuri'], correctIndex: 1, explanation: 'Bharatanatyam has deep roots in Tamil Nadu.', hints: ['Its name includes “Bharata”.'], timeLimit: 20 },
      { id: 'cc-3', prompt: 'What is the main language of Tamil Nadu?', options: ['Telugu', 'Kannada', 'Tamil', 'Malayalam'], correctIndex: 2, explanation: 'Tamil is the official language of Tamil Nadu.', hints: ['It is one of the world’s oldest living classical languages.'], timeLimit: 20 },
    ],
  },
  {
    id: 'number-ninja', title: 'Number Ninja: Brain Blitz', description: 'Patterns, puzzles and quick mental maths.', category: 'MATH', subject: 'Mathematics', difficulty: 'Hard', plays: 5920, creator: 'The Brain Gym', featured: true,
    questions: [
      { id: 'nn-1', prompt: 'What is 15% of 200?', options: ['20', '25', '30', '35'], correctIndex: 2, explanation: '10% of 200 is 20, and 5% is 10, so 15% is 30.', hints: ['Find 10%, then add another 5%.'], timeLimit: 15 },
      { id: 'nn-2', prompt: 'What number comes next: 2, 6, 18, 54, …?', options: ['108', '144', '162', '216'], correctIndex: 2, explanation: 'Each number is multiplied by three.', hints: ['Look at the ratio between neighboring numbers.'], timeLimit: 15 },
      { id: 'nn-3', prompt: 'A square has a perimeter of 36 cm. What is its area?', options: ['64 cm²', '72 cm²', '81 cm²', '96 cm²'], correctIndex: 2, explanation: 'Each side is 36 ÷ 4 = 9 cm; area is 9 × 9 = 81 cm².', hints: ['First find the length of one side.'], timeLimit: 15 },
    ],
  },
  {
    id: 'green-future', title: 'Planet Fixers', description: 'Small choices, big ideas for a greener future.', category: 'SCIENCE', subject: 'Environment', difficulty: 'Easy', plays: 4210, creator: 'Eco Explorers',
    questions: [
      { id: 'gf-1', prompt: 'Which energy source is renewable?', options: ['Coal', 'Solar', 'Diesel', 'Natural gas'], correctIndex: 1, explanation: 'Solar energy is replenished continuously by the Sun.', hints: ['It comes from sunlight.'], timeLimit: 20 },
      { id: 'gf-2', prompt: 'Which action reduces single-use plastic?', options: ['Use a refillable bottle', 'Double-bag groceries', 'Use plastic straws', 'Buy bottled water'], correctIndex: 0, explanation: 'A reusable bottle replaces many disposable ones.', hints: ['Choose something you can use again.'], timeLimit: 20 },
    ],
  },
  {
    id: 'pixel-history', title: 'Pixel-perfect History', description: 'Big moments, unexpected facts and timeline twists.', category: 'HISTORY', subject: 'History', difficulty: 'Medium', plays: 3890, creator: 'The Timekeepers',
    questions: [
      { id: 'ph-1', prompt: 'Which ancient civilization built the city of Machu Picchu?', options: ['Maya', 'Inca', 'Aztec', 'Olmec'], correctIndex: 1, explanation: 'Machu Picchu was built by the Inca in the 15th century.', hints: ['The empire was based in the Andes.'], timeLimit: 20 },
      { id: 'ph-2', prompt: 'The printing press in Europe is associated with whom?', options: ['Galileo', 'Gutenberg', 'Newton', 'Copernicus'], correctIndex: 1, explanation: 'Johannes Gutenberg developed a movable-type printing press in Europe.', hints: ['His first name was Johannes.'], timeLimit: 20 },
    ],
  },
  {
    id: 'code-crack', title: 'Code Crackers', description: 'Logic, loops and computing fundamentals.', category: 'TECH', subject: 'Technology', difficulty: 'Medium', plays: 2720, creator: 'Byte Buddies',
    questions: [
      { id: 'ccr-1', prompt: 'What does HTML stand for?', options: ['HyperText Markup Language', 'High Transfer Machine Link', 'Home Tool Markup Language', 'Hyperlink Text Mode Logic'], correctIndex: 0, explanation: 'HTML is the standard markup language for web pages.', hints: ['It describes the structure of web content.'], timeLimit: 20 },
      { id: 'ccr-2', prompt: 'Which value represents “nothing” in JavaScript?', options: ['undefined only', 'null only', 'null and undefined', 'zero'], correctIndex: 2, explanation: 'Both null and undefined can represent an absence of a value, though they differ.', hints: ['One is assigned intentionally; the other is often implicit.'], timeLimit: 20 },
    ],
  },
];

export function formatPlays(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k` : String(value);
}
