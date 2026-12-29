/**
 * The roads that have a card (`npm run roadcards:build`): id | name | country | the road's number or name as
 * OpenStreetMap has it ('*' = no one name) | points it runs through, lat,lng | w = usually shut in winter.
 * Names are the roads' own, never an event's, a series' or a trade mark's.
 */
export const LIST = `
cat-and-fiddle|Cat and Fiddle Road|GB|A537|53.2587,-2.1257;53.2590,-1.9122
snake-pass|Snake Pass|GB|A57|53.4433,-1.9490;53.3745,-1.7060
buttertubs|Buttertubs Pass|GB|*|54.3150,-2.2010;54.3800,-2.1660
hardknott|Hardknott and Wrynose|GB|*|54.3960,-3.2580;54.4200,-3.0530
kirkstone|Kirkstone Pass|GB|A592|54.3930,-2.9150;54.5300,-2.9370
honister|Honister Pass|GB|B5289|54.5145,-3.1690;54.5410,-3.2770
hartside|Hartside Pass|GB|A686|54.7290,-2.5920;54.8110,-2.4400
black-mountain|Black Mountain Pass|GB|A4069|51.9390,-3.8790;51.8150,-3.8680
llanberis|Llanberis Pass|GB|A4086|53.1190,-4.1290;53.1040,-3.9130
horseshoe|Horseshoe Pass|GB|A542|52.9710,-3.1720;53.0580,-3.1870
gospel-pass|Gospel Pass|GB|*|52.0700,-3.1220;51.9450,-3.0370
cheddar|Cheddar Gorge|GB|B3135|51.2790,-2.7760;51.2870,-2.7010
dartmoor|Dartmoor Crossing|GB|B3212|50.6610,-3.7650;50.4920,-4.0850
ditchling|Ditchling Beacon|GB|*|50.9190,-0.1150;50.8800,-0.1085
mountain-road|Mountain Road, Isle of Man|IM|A18|54.3210,-4.3850;54.1700,-4.4790
bealach|Bealach na Bà|GB|*|57.4090,-5.6060;57.4330,-5.8120
glencoe|Glen Coe|GB|A82|56.4360,-4.7110;56.6830,-5.1010
lecht|The Lecht|GB|A939|57.1610,-3.2470;57.2530,-3.3790
conor-pass|Conor Pass|IE|*|52.1500,-10.2560;52.1820,-10.2080;52.2150,-10.1760
healy-pass|Healy Pass|IE|R574|51.6930,-9.7250;51.7660,-9.7700
sally-gap|Sally Gap|IE|R115|53.0090,-6.2960;53.2000,-6.2890
stelvio|Stelvio Pass|IT|SS38|46.6190,10.5930;46.4680,10.3720|w
gavia|Gavia Pass|IT|SS300|46.4140,10.4970;46.2600,10.5100|w
grossglockner|Grossglockner High Alpine Road|AT|lockner|47.2260,12.8250;47.0400,12.8420|w
timmelsjoch|Timmelsjoch|AT|immelsjoch|Rombo|46.9390,11.0270;46.8130,11.2460|w
silvretta|Silvretta High Alpine Road|AT|ilvretta|46.9700,10.0580;46.9150,10.0900;46.9680,10.1870|w
nockalm|Nockalm Road|AT|ockalm|46.9640,13.7450;46.8580,13.8900|w
furka|Furka Pass|CH|19|46.5990,8.5020;46.5620,8.3610|w
grimsel|Grimsel Pass|CH|6|46.7040,8.2290;46.5620,8.3610|w
susten|Susten Pass|CH|11|46.7040,8.2290;46.7070,8.5990|w
klausen|Klausen Pass|CH|17|46.8800,8.6440;46.9210,8.9980|w
tremola|Tremola, Gotthard|CH|*|46.5290,8.6110;46.5440,8.5750;46.5590,8.5610|w
splugen|Splügen Pass|IT|*|46.5530,9.3230;46.3200,9.3980|w
giau|Passo Giau|IT|638|46.4520,12.0380;46.5270,12.1130|w
pordoi|Passo Pordoi|IT|48|46.4770,11.7710;46.4970,11.8740
iseran|Col de l'Iseran|FR|902|45.4480,6.9800;45.3720,7.0470|w
galibier|Col du Galibier|FR|902|45.1660,6.4290;45.0350,6.4050|w
alpe-dhuez|Alpe d'Huez|FR|211|45.0590,6.0380;45.0920,6.0700
bonette|Cime de la Bonette|FR|Bonette|44.4180,6.7320;44.2570,6.9250|w
turini|Col de Turini|FR|*|43.8780,7.4490;43.9900,7.3310
ventoux|Mont Ventoux|FR|974|44.1250,5.1800;44.1740,5.2790;44.1740,5.1320|w
verdon|Gorges du Verdon|FR|952|43.8460,6.2210;43.8470,6.5130
route-napoleon|Route Napoléon|FR|85|43.6580,6.9240;43.8470,6.5130;44.0930,6.2360
schwarzwald|Black Forest High Road|DE|500|Schwarzwaldhoch|48.7500,8.2450;48.6690,8.2300;48.5970,8.2020;48.4830,8.3000
tourmalet|Col du Tourmalet|FR|918|42.8720,-0.0030;42.9830,0.2270|w
aubisque|Col d'Aubisque|FR|918|42.9880,-0.4240;43.0040,-0.0990|w
sa-calobra|Sa Calobra|ES|2141|39.8270,2.8170;39.8500,2.8030
formentor|Cap de Formentor|ES|2210|39.9060,3.0830;39.9600,3.2110
ronda|Ronda Road|ES|397|36.7380,-5.1640;36.4860,-4.9920
covadonga|Lakes of Covadonga|ES|CO-4|43.3090,-5.0540;43.2720,-4.9870
teide|Teide Road, Tenerife|ES|21|28.3870,-16.5230;28.1580,-16.6360
douro|Douro Valley Road|PT|222|41.1540,-7.7830;41.1530,-7.6830;41.1890,-7.5480
serra-da-estrela|Serra da Estrela|PT|339|338|40.2800,-7.5060;40.4200,-7.7030
amalfi|Amalfi Coast Road|IT|163|40.6140,14.4440;40.6720,14.7270
orientale-sarda|Orientale Sarda|IT|125|40.2920,9.5890;40.0320,9.6640
futa|Futa Pass|IT|SS65|SR65|43.9620,11.3250;44.0930,11.2760;44.2690,11.3240
san-boldo|Passo San Boldo|IT|635|45.9870,12.1620;46.0810,12.1350
vrsic|Vršič Pass|SI|206|46.4840,13.7870;46.3800,13.7530|w
kotor|Kotor Serpentine|ME|*|42.4080,18.7680;42.4330,18.8290
jadranska|Adriatic Highway|HR|8|44.9890,14.9060;44.5270,15.0740
transfagarasan|Transfăgărășan|RO|7C|45.7290,24.5750;45.3660,24.6310;45.1390,24.6780|w
transalpina|Transalpina|RO|67C|45.1810,23.6720;45.9580,23.5660|w
trollstigen|Trollstigen|NO|63/|62.5500,7.6700;62.4560,7.6700;62.3250,7.3700|w
atlantic-road|Atlantic Road|NO|64|62.9760,7.2690;63.0060,7.4590
lysebotn|Lysebotn Road|NO|Lyse|59.0550,6.6500;58.9490,6.9750|w
sognefjellet|Sognefjellet|NO|55|61.8380,8.5680;61.4040,7.2950|w
d915|D915, Bayburt to Of|TR|915|40.2550,40.2250;40.7470,40.2420|w
georgian-military|Georgian Military Road|GE|*|42.6560,44.6430;42.3510,44.6890
deals-gap|Deals Gap|US|129|35.4667,-83.9194;35.5240,-83.9900
cherohala|Cherohala Skyway|US|165|143|herohala|35.3630,-84.2960;35.3560,-83.8880
skyline-drive|Skyline Drive|US|Skyline|38.9050,-78.1970;38.6610,-78.3210;38.3590,-78.5470;38.0330,-78.8590
blue-ridge|Blue Ridge Parkway|US|Blue Ridge P|38.0310,-78.8580;37.4440,-79.6040;36.7500,-80.4060;36.1480,-81.6790;35.9550,-81.9260;35.6990,-82.3800;35.4030,-82.7540;35.5060,-83.3000
beartooth|Beartooth Highway|US|212|45.1850,-109.2470;45.0200,-109.9330|w
going-to-the-sun|Going-to-the-Sun Road|US|Sun R|48.5270,-113.9860;48.7470,-113.4390|w
million-dollar|Million Dollar Highway|US|550|38.0230,-107.6710;37.8110,-107.6640
pikes-peak|Pikes Peak Highway|US|Pikes|38.9130,-104.9860;38.8400,-105.0420
independence|Independence Pass|US|82|39.1800,-106.8020;39.0820,-106.3820|w
angeles-crest|Angeles Crest Highway|US|CA 2|34.2130,-118.1960;34.2700,-118.0960;34.3480,-117.9200;34.3610,-117.6330|w
big-sur|Big Sur Coast|US|CA 1|36.5380,-121.9090;35.6440,-121.1890
tioga|Tioga Pass|US|Tioga|120|37.7530,-119.7980;37.9500,-119.1190|w
needles|Needles Highway|US|87|43.8460,-103.5620;43.8380,-103.5470;43.7610,-103.4640|w
kancamagus|Kancamagus Highway|US|112|44.0460,-71.6700;43.9760,-71.1270
hana|Road to Hāna|US|36|20.9160,-156.3800;20.7570,-155.9900
hill-country|Hill Country 337|US|337|29.7970,-99.2480;29.7270,-99.7620
overseas|Overseas Highway|US|US 1|25.4480,-80.4770;24.5550,-81.7820
icefields|Icefields Parkway|CA|93|51.4430,-116.2000;52.8620,-118.0780
cabot-trail|Cabot Trail|CA|Cabot|46.6360,-61.0090;46.6800,-60.3950
sea-to-sky|Sea-to-Sky Highway|CA|99|49.3760,-123.2720;50.1160,-122.9570
caracoles|Los Caracoles|CL|60|-32.8350,-70.1290;-32.8640,-70.1620|w
rio-do-rastro|Serra do Rio do Rastro|BR|390|-28.3930,-49.3960;-28.3370,-49.6240
chapmans-peak|Chapman's Peak Drive|ZA|M6|-34.0500,18.3590;-34.1030,18.3780
swartberg|Swartberg Pass|ZA|Swartberg|-33.2270,22.0300;-33.4080,22.1100
franschhoek|Franschhoek Pass|ZA|R45|-33.9140,19.1300;-33.9990,19.2000
clarence-drive|Clarence Drive|ZA|R44|-34.1640,18.8570;-34.3010,18.8170
tichka|Tizi n'Tichka|MA|N9|31.5640,-7.6620;31.1570,-7.4650
dades|Dadès Gorge|MA|R704|31.3730,-5.9900;31.5560,-5.9100
jebel-hafeet|Jebel Hafeet|AE|*|24.0970,55.7540;24.0580,55.7770
khardung-la|Khardung La|IN|*|34.1640,77.5850;34.5140,77.6790
hai-van|Hải Vân Pass|VN|Hải Vân|16.2270,108.0880;16.1870,108.1310;16.1300,108.1250
ma-pi-leng|Mã Pí Lèng Pass|VN|4C|23.2780,105.3620;23.1630,105.4110
doi-inthanon|Doi Inthanon|TH|1009|18.4190,98.6770;18.5870,98.4870
nan-1148|Highway 1148, Nan|TH|1148|19.1200,100.8130;19.5200,100.3030
wuling|Wuling Pass|TW|14|24.0230,121.1310;24.1820,121.3110
izu-skyline|Izu Skyline|JP|伊豆スカイライン|35.1090,139.0380;34.9990,139.0470;34.8750,139.0470
bandai-azuma|Bandai-Azuma Skyline|JP|吾妻スカイライン|37.7640,140.3400;37.7230,140.2560;37.6640,140.2700|w
great-ocean-road|Great Ocean Road|AU|B100|Great Ocean|-38.3310,144.3240;-38.5400,143.9760;-38.7570,143.6690;-38.6800,143.3850;-38.6190,142.9960;-38.3860,142.5930
oxley|Oxley Highway|AU|B56|-31.4580,152.7320;-30.9850,151.5930
great-alpine|Great Alpine Road|AU|B500|-36.7300,146.9600;-37.0990,147.5950
alpine-way|Alpine Way|AU|Alpine|-36.2170,148.1310;-36.5050,148.3070;-36.4150,148.6230
putty|Putty Road|AU|Putty|-33.3620,150.7280;-32.6100,151.1500
crown-range|Crown Range Road|NZ|Crown|Cardrona|-44.9730,168.8640;-44.7000,169.1350
milford|Milford Road|NZ|94|-45.4150,167.7180;-44.6710,167.9260
arthurs-pass|Arthur's Pass|NZ|73|-43.3370,171.9280;-42.5850,171.1300
forgotten-world|Forgotten World Highway|NZ|43|-39.3400,174.2840;-38.8830,175.2620
`;

/** Roads the routers won't take whole (shut in winter, a break in the name): joined up from their own pieces in OpenStreetMap. Overpass filter, box, ends (lat, lng), and how wide a break to jump. */
export const WAYS: Record<string, [filter: string, box: string, from: [number, number], to: [number, number], jump?: number]> = {
  ditchling: ['["name"~"Beacon|Ditchling Bostall|Ditchling Road"]', '50.875,-0.14,50.925,-0.09', [50.919, -0.115], [50.883, -0.1135]],
  silvretta: ['["name"~"Silvretta"]', '46.86,9.95,47.0,10.25', [46.97, 10.058], [46.968, 10.187], 3500],
  needles: ['["name"~"Needles"]', '43.70,-103.65,43.90,-103.40', [43.846, -103.562], [43.761, -103.464]],
  'bandai-azuma': ['["ref"~"70"]', '37.6,140.1,37.85,140.45', [37.764, 140.34], [37.664, 140.27]],
  'izu-skyline': ['["name"~"伊豆スカイライン"]', '34.8,138.9,35.2,139.15', [35.109, 139.038], [34.875, 139.047]],
  'conor-pass': ['["highway"~"^(primary|secondary|tertiary|unclassified)$"]', '52.13,-10.29,52.24,-10.14', [52.141, -10.262], [52.222, -10.165]],
  douro: ['["ref"~"222"]', '41.10,-7.85,41.22,-7.50', [41.154, -7.783], [41.189, -7.548]],
  futa: ['["ref"~"65"]["highway"~"primary|secondary|trunk"]', '43.93,11.18,44.29,11.40', [43.962, 11.325], [44.269, 11.324]],
  'great-ocean-road': ['["name"~"Great Ocean Road|Mountjoy|Ocean Road|Commercial Road|Lord Street|Morris Street|Tregea|Surf Coast|Collingwood|Minapre"]["highway"~"primary|secondary|trunk|tertiary"]', '-38.90,142.5,-38.25,144.4', [-38.331, 144.324], [-38.386, 142.593]],
  'angeles-crest': ['["name"~"Angeles Crest"]', '34.18,-118.25,34.45,-117.55', [34.213, -118.196], [34.361, -117.633]],
  'blue-ridge': ['["name"~"Blue Ridge P"]["highway"!~"path|footway|cycleway|service|track"]', '35.3,-83.4,38.1,-78.8', [38.031, -78.858], [35.506, -83.3], 3500],
};
