// Canonical read-only starter quiz decks matching frontend-app/src/lib/seed.ts.
// Intentionally kept outside db.data.quizzes so GET /api/quizzes (user library)
// stays isolated and unauthenticated GET /api/quizzes returns [].

const SEED_TIMESTAMP = new Date(Date.UTC(2026, 0, 10)).toISOString();

let qCounter = 0;
function q(prompt, options, correctIndex, mediaUrl, hints = [], extra = {}) {
  qCounter += 1;
  return {
    id: `sq${qCounter}`,
    type: 'mcq',
    prompt,
    options,
    correctIndex,
    correctIndices: [correctIndex],
    explanation: extra.explanation || '',
    hints,
    timeLimit: extra.timeLimit || 20,
    mediaType: 'none',
    ...(mediaUrl ? { mediaEmoji: mediaUrl } : {}),
  };
}

function tf(prompt, isTrue, mediaUrl, hints = [], extra = {}) {
  return q(prompt, ['True', 'False'], isTrue ? 0 : 1, mediaUrl, hints, { timeLimit: 10, ...extra });
}

function starter(id, title, description, subject, difficulty, emoji, theme, questions) {
  return {
    id,
    title,
    description,
    subject,
    categoryId: subject.toLowerCase(),
    difficulty,
    cover: { emoji, theme },
    coverUrl: '',
    creatorId: null,
    creatorName: 'Andzee Team',
    isPublished: true,
    isArchived: false,
    isSeed: true,
    plays: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    questions: questions.map((item, idx) => ({ ...item, orderIndex: idx })),
  };
}

export const STARTER_QUIZZES = [
  starter('seed-capitals', 'World Capitals Blitz', 'Race around the globe and name the capital cities before the clock runs out.', 'Geography', 'Easy', '🌍', 2, [
    q('What is the capital of Australia?', ['Sydney', 'Canberra', 'Melbourne', 'Perth'], 1, '🦘', ['It was purpose-built as a compromise between two rival cities.', "Its name is often said to mean 'meeting place'.", 'It sits inside the Australian Capital Territory.']),
    q('Which city is the capital of Canada?', ['Toronto', 'Vancouver', 'Ottawa', 'Montreal'], 2, '🍁', ['It sits on a river of the same name.', 'It is in the province of Ontario.', "It is not the country's largest city."]),
    q('Brasília is the capital of which country?', ['Argentina', 'Portugal', 'Brazil', 'Colombia'], 2, '🌴', ["The country's official language is Portuguese.", 'It is the largest country in South America.']),
    tf('Istanbul is the capital of Turkey.', false, '🕌', ["Istanbul is the country's largest city, but size isn't everything.", 'The capital moved when the republic was founded in 1923.']),
    q('What is the capital of Japan?', ['Kyoto', 'Osaka', 'Tokyo', 'Hiroshima'], 2, '🗾', ['It used to be called Edo.', 'It hosted the 2020 Summer Olympics.'], { timeLimit: 10 }),
    q('Which of these is the capital of Kenya?', ['Nairobi', 'Mombasa', 'Kampala', 'Addis Ababa'], 0, '🦒', ["Its name comes from a Maasai phrase meaning 'cool water'.", 'It has a national park inside the city limits.']),
    q('What is the capital of Egypt?', ['Alexandria', 'Cairo', 'Giza', 'Luxor'], 1, '🐫', ['It sits on the Nile River.', 'The famous pyramids are just outside it.']),
    q('Reykjavík is the capital of which country?', ['Norway', 'Finland', 'Iceland', 'Denmark'], 2, '🌋', ['It is the northernmost capital of a sovereign state.', 'The country is famous for geysers and volcanoes.']),
  ]),
  starter('seed-space', 'Space & Planets', 'Blast off through the solar system. Planets, stars and famous missions.', 'Science', 'Medium', '🪐', 7, [
    q('Which planet is known as the Red Planet?', ['Venus', 'Mars', 'Jupiter', 'Mercury'], 1, '🔴', ['Its color comes from iron oxide, also known as rust.', 'It has Olympus Mons, the tallest volcano in the solar system.'], { timeLimit: 10 }),
    q('What is the largest planet in our solar system?', ['Saturn', 'Neptune', 'Jupiter', 'Earth'], 2, '🪐', ['It has a giant storm called the Great Red Spot.', 'It is named after the king of the Roman gods.']),
    tf('The Sun is a star.', true, '☀️', ['It produces energy through nuclear fusion.', 'Astronomers classify it as a G-type main-sequence object.']),
    q('Which planet is closest to the Sun?', ['Mercury', 'Venus', 'Earth', 'Mars'], 0, '🌡️', ['It is also the smallest planet.', 'It is named after the Roman messenger god.']),
    q('What galaxy do we live in?', ['Andromeda', 'Milky Way', 'Triangulum', 'Whirlpool'], 1, '🌌', ['It is named after how it looks in the night sky.', 'It is a barred spiral galaxy.']),
    q('Who was the first person to walk on the Moon?', ['Buzz Aldrin', 'Yuri Gagarin', 'Neil Armstrong', 'Michael Collins'], 2, '🌕', ['It happened during Apollo 11 in 1969.', 'He was the mission commander.']),
    q('Which planet has the most prominent ring system?', ['Uranus', 'Saturn', 'Neptune', 'Mars'], 1, '💫', ['It is the sixth planet from the Sun.', 'Its rings are made mostly of ice.']),
    q('Roughly how long does sunlight take to reach Earth?', ['8 seconds', '8 minutes', '8 hours', '8 days'], 1, '⏱️', ['Light travels about 300,000 km every second.', 'Earth is about 150 million km from the Sun.'], { timeLimit: 30 }),
  ]),
  starter('seed-code', 'Code & Computers', 'Bits, bytes and programming trivia for curious minds.', 'Technology', 'Medium', '💻', 0, [
    q("What does 'HTML' stand for?", ['HyperText Markup Language', 'High Tech Modern Language', 'Hyperlink Transfer Markup Logic', 'Home Tool Markup Language'], 0, '🌐', ['It describes the structure of web pages.', "The 'M' is about marking up content."]),
    q('Which company created the JavaScript language?', ['Microsoft', 'Netscape', 'Apple', 'Sun Microsystems'], 1, '⚡', ['The first version was written in about 10 days in 1995.', 'The company made an early web browser called Navigator.']),
    q('In binary, what is 1 + 1?', ['2', '11', '10', '01'], 2, '🧮', ['Binary only uses the digits 0 and 1.', 'You carry over, just like 9 + 1 in decimal.']),
    tf('RAM keeps its data when the power is switched off.', false, '🔌', ['RAM is volatile memory.', "That's why you save files to disk."]),
    q('Which of these is NOT a programming language?', ['Python', 'Rust', 'HTTP', 'Kotlin'], 2, '🐍', ['One of these is a protocol for transferring web pages.', 'Look for the acronym.']),
    q("What does 'CPU' stand for?", ['Central Processing Unit', 'Computer Personal Unit', 'Core Power Utility', 'Central Program Uploader'], 0, '🧠', ["It's often called the brain of the computer.", 'It executes program instructions.'], { timeLimit: 10 }),
    q('Which symbol starts a comment in Python?', ['//', '#', '<!--', '--'], 1, '💬', ["It's also called a hash or pound sign.", "It's the same symbol used for hashtags."]),
  ]),
  starter('seed-animals', 'Animal Kingdom', 'From tiny spiders to giant whales. How well do you know the wild?', 'Animals', 'Easy', '🦁', 4, [
    q('What is the largest mammal on Earth?', ['African elephant', 'Blue whale', 'Giraffe', 'Sperm whale'], 1, '🐋', ['It lives in the ocean.', 'Its heart can be as big as a small car.']),
    q('How many legs does a spider have?', ['6', '8', '10', '12'], 1, '🕷️', ['Insects have 6, and spiders have more.', "It's the same number as an octopus's arms."], { timeLimit: 10 }),
    tf('A group of lions is called a pride.', true, '🦁', ['The word also means a feeling of satisfaction.', 'Lions are the most social of the big cats.']),
    q('Which flightless bird is an excellent swimmer?', ['Penguin', 'Ostrich', 'Kiwi', 'Emu'], 0, '🐧', ['It lives mostly in the Southern Hemisphere.', "It 'flies' underwater using its flippers."]),
    q('What do giant pandas mainly eat?', ['Fish', 'Bamboo', 'Insects', 'Berries'], 1, '🐼', ["It's actually a type of grass.", 'They can eat more than 12 kg of it a day.']),
    q('Which animal is the fastest on land?', ['Lion', 'Pronghorn', 'Cheetah', 'Greyhound'], 2, '🐆', ["It's a big cat with spotted fur.", 'It can hit about 100 km/h in short bursts.']),
    q('How many hearts does an octopus have?', ['1', '2', '3', '4'], 2, '🐙', ['More than a human has.', 'Two of them pump blood through the gills.']),
  ]),
  starter('seed-math', 'Math Sprint', 'Quick-fire arithmetic and number puzzles. Speed matters!', 'Math', 'Easy', '➗', 3, [
    q('What is 7 × 8?', ['54', '56', '58', '64'], 1, '✖️', ["It's an even number.", "It's 4 less than 60."], { timeLimit: 10 }),
    q('What is the square root of 144?', ['11', '12', '13', '14'], 1, '📐', ["It's a dozen.", 'x × x = 144'], { timeLimit: 10 }),
    tf("A triangle's interior angles always add up to 180°.", true, '🔺', ['Think about a straight line.', 'This holds for flat (Euclidean) triangles.']),
    q('What is 15% of 200?', ['15', '20', '30', '35'], 2, '💯', ['10% of 200 is 20.', 'Add half of that on top.']),
    q('Which of these numbers is prime?', ['21', '27', '29', '33'], 2, '🔢', ["It's only divisible by 1 and itself.", "It's just below 30."]),
    q('What is π rounded to two decimal places?', ['3.12', '3.14', '3.16', '3.41'], 1, '🥧', ['Pi Day is celebrated on March 14.', 'It starts with 3.1…'], { timeLimit: 10 }),
    q('How many sides does a hexagon have?', ['5', '6', '7', '8'], 1, '🐝', ['Bees build honeycomb cells in this shape.', 'One more than a pentagon.'], { timeLimit: 10 }),
    q('What is 2 to the power of 10?', ['100', '512', '1000', '1024'], 3, '⚡', ["It's the number of bytes in a kibibyte.", "It's just over a thousand."]),
  ]),
  starter('seed-history', 'History Heroes', 'Empires, revolutions and legendary figures. A tough one!', 'History', 'Hard', '🏛️', 6, [
    q('In which year did World War II end?', ['1918', '1939', '1945', '1950'], 2, '🕊️', ['The United Nations was founded the same year.', 'The war lasted about six years.']),
    q('Who was the first President of the United States?', ['Thomas Jefferson', 'Abraham Lincoln', 'George Washington', 'John Adams'], 2, '🗽', ['He commanded the Continental Army.', 'His face is on the one-dollar bill.'], { timeLimit: 10 }),
    q('Ancient Rome was famously built on how many hills?', ['5', '7', '9', '12'], 1, '🏛️', ['Many people consider it a lucky number.', "It's the number of days in a week."]),
    tf('The Great Wall of China was built during a single dynasty.', false, '🧱', ['Construction spanned many centuries.', 'The Ming dynasty rebuilt much of what we see today.']),
    q('Which civilization built Machu Picchu?', ['Aztec', 'Maya', 'Inca', 'Olmec'], 2, '⛰️', ['It sits high in the Andes mountains of Peru.', 'Their capital was Cusco.']),
    q('Who painted the Mona Lisa?', ['Michelangelo', 'Leonardo da Vinci', 'Raphael', 'Donatello'], 1, '🖼️', ['He was also an inventor and engineer.', 'He was born near a town called Vinci.']),
    q('In which year did the Berlin Wall fall?', ['1985', '1989', '1991', '1993'], 1, '🔨', ['It happened two years before the Soviet Union dissolved.', 'It was the late 1980s.']),
    q('Which empire did Genghis Khan found?', ['Ottoman', 'Mongol', 'Persian', 'Byzantine'], 1, '🐎', ['It became the largest contiguous land empire in history.', 'Its people came from the Central Asian steppe.']),
  ]),
  starter('seed-food', 'Food Around the World', 'A tasty tour of dishes, spices and ingredients from every continent.', 'Food', 'Easy', '🍣', 1, [
    q("Sushi is most closely associated with which country's cuisine?", ['China', 'Japan', 'Korea', 'Thailand'], 1, '🍣', ['Its capital is Tokyo.', 'The dish usually pairs vinegared rice with seafood.'], { timeLimit: 10 }),
    q('What is the main ingredient in guacamole?', ['Tomato', 'Avocado', 'Lime', 'Pepper'], 1, '🥑', ["It's a green fruit with a big pit.", "It is sometimes called an 'alligator pear'."]),
    tf('Pizza Margherita is named after a queen.', true, '🍕', ['Its colors match the Italian flag.', 'The legend ties it to a royal visit to Naples in 1889.']),
    q('Which spice is the most expensive by weight?', ['Vanilla', 'Saffron', 'Cardamom', 'Cinnamon'], 1, '🌸', ['It comes from the stigmas of a crocus flower.', 'It gives paella its golden color.']),
    q('Paella is a traditional dish from which country?', ['Italy', 'Mexico', 'Spain', 'Portugal'], 2, '🥘', ['It originated in Valencia.', "It's cooked in a wide, shallow pan."]),
    q('What is tofu made from?', ['Rice', 'Soybeans', 'Wheat', 'Chickpeas'], 1, '🥢', ["It's made by curdling a kind of plant milk.", 'Edamame are the young pods of this bean.']),
    q('Which spiky fruit is famous for its very strong smell?', ['Mango', 'Jackfruit', 'Durian', 'Papaya'], 2, '👑', ["It's banned on some public transport because of the smell.", "It's called the 'king of fruits' in Southeast Asia."]),
  ]),
  starter('seed-pop', 'Pop Culture & Games', "Movies, music, games and sports. Prove you're the ultimate fan.", 'Entertainment', 'Medium', '🎮', 5, [
    q('Which company created the Super Mario franchise?', ['Sega', 'Sony', 'Nintendo', 'Atari'], 2, '🍄', ["It's based in Kyoto, Japan.", 'It also makes the Switch console.'], { timeLimit: 10 }),
    q('In Minecraft, which block do you need to build a Nether portal?', ['Diamond', 'Obsidian', 'Gold', 'Redstone'], 1, '⛏️', ['It forms when water meets lava.', 'You need a diamond pickaxe to mine it.']),
    tf('The Beatles formed in Liverpool, England.', true, '🎸', ['The city is famous for its docks and football clubs.', 'They played regularly at the Cavern Club.']),
    q("Which film series features the line 'May the Force be with you'?", ['Star Trek', 'Star Wars', 'The Matrix', 'Avatar'], 1, '⚔️', ['It features lightsabers.', 'Darth Vader is its most famous villain.'], { timeLimit: 10 }),
    q('How many players per team are on the field in a soccer match?', ['9', '10', '11', '12'], 2, '⚽', ['That count includes the goalkeeper.', "It's the same size as a cricket team."]),
    q('What is the wizarding school in Harry Potter called?', ['Durmstrang', 'Hogwarts', 'Beauxbatons', 'Ilvermorny'], 1, '🧙', ['It has four houses.', 'Its headmaster is Albus Dumbledore.']),
    q('Which instrument usually has 88 keys?', ['Organ', 'Accordion', 'Piano', 'Harpsichord'], 2, '🎹', ['It has black and white keys.', 'Chopin wrote most of his music for it.']),
  ]),
];

const STARTER_MAP = new Map(STARTER_QUIZZES.map((quiz) => [quiz.id, quiz]));

export function getStarterQuizById(id) {
  if (!id) return null;
  const found = STARTER_MAP.get(String(id).trim());
  if (!found) return null;
  return {
    ...found,
    questions: found.questions.map((item) => ({ ...item, options: [...item.options], correctIndices: [...item.correctIndices], hints: [...item.hints] })),
  };
}
