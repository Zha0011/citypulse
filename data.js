// Демо-данные: остановки стоят в реальных точках Астаны,
// но линии, интервалы и скорости условные — для прототипа.

const STOPS = [
  { id: 'astana1',    name: 'Вокзал Астана-1',          lat: 51.1950, lng: 71.4092 },
  { id: 'saryarka',   name: 'Абая — Сарыарка',          lat: 51.1690, lng: 71.4190 },
  { id: 'respublika', name: 'Проспект Республики',      lat: 51.1620, lng: 71.4370 },
  { id: 'enu',        name: 'ЕНУ им. Гумилёва',         lat: 51.1618, lng: 71.4660 },
  { id: 'park',       name: 'Центральный парк',         lat: 51.1515, lng: 71.4235 },
  { id: 'khanshatyr', name: 'Хан Шатыр',                lat: 51.1324, lng: 71.4036 },
  { id: 'keruen',     name: 'ТРЦ Керуен',               lat: 51.1300, lng: 71.4250 },
  { id: 'baiterek',   name: 'Байтерек',                 lat: 51.1283, lng: 71.4305 },
  { id: 'akorda',     name: 'Ак Орда',                  lat: 51.1259, lng: 71.4460 },
  { id: 'kazakheli',  name: 'Монумент «Қазақ Елі»',     lat: 51.1255, lng: 71.4580 },
  { id: 'pyramid',    name: 'Дворец мира и согласия',   lat: 51.1230, lng: 71.4635 },
  { id: 'hazret',     name: 'Мечеть Хазрет Султан',     lat: 51.1253, lng: 71.4720 },
  { id: 'nurlyzhol',  name: 'Вокзал Нурлы Жол',         lat: 51.1118, lng: 71.5310 },
  { id: 'botanic',    name: 'Ботанический сад',         lat: 51.1120, lng: 71.4150 },
  { id: 'mangilik',   name: 'Проспект Мангилик Ел',     lat: 51.1080, lng: 71.4340 },
  { id: 'arena',      name: 'Астана Арена',             lat: 51.1081, lng: 71.4024 },
  { id: 'expo',       name: 'EXPO — Mega Silk Way',     lat: 51.0890, lng: 71.4160 },
  { id: 'nu',         name: 'Назарбаев Университет',    lat: 51.0906, lng: 71.3984 },
  { id: 'airport',    name: 'Аэропорт Астаны',          lat: 51.0270, lng: 71.4610 },
];

// interval — минут между автобусами, speed — км/ч с учётом остановок
const LINES = [
  { id: '10', color: '#56A9F5', interval: 8,  speed: 23, stops: ['astana1', 'saryarka', 'park', 'khanshatyr', 'arena', 'nu'] },
  { id: '12', color: '#39D6C0', interval: 10, speed: 23, stops: ['astana1', 'respublika', 'enu', 'kazakheli', 'hazret', 'nurlyzhol'] },
  { id: '21', color: '#9D8CFF', interval: 7,  speed: 23, stops: ['nu', 'expo', 'mangilik', 'keruen', 'baiterek', 'akorda', 'pyramid'] },
  { id: '40', color: '#F2B84B', interval: 15, speed: 25, stops: ['airport', 'expo', 'botanic', 'khanshatyr', 'park', 'respublika'] },
  { id: '46', color: '#FF7E9D', interval: 9,  speed: 23, stops: ['khanshatyr', 'keruen', 'baiterek', 'akorda', 'kazakheli', 'nurlyzhol'] },
  { id: '37', color: '#7FE0FF', interval: 12, speed: 23, stops: ['park', 'respublika', 'enu', 'hazret', 'pyramid', 'akorda'] },
  { id: '32', color: '#B5E36B', interval: 11, speed: 23, stops: ['nurlyzhol', 'pyramid', 'akorda', 'mangilik', 'arena', 'botanic'] },
  { id: '500', color: '#EAF2FB', interval: 20, speed: 34, express: true, stops: ['airport', 'mangilik', 'baiterek', 'park', 'astana1'] },
];

// Условная погода для Smart Choice (декабрь в Астане)
const WEATHER = { temp: -18, wind: 7 };
