// O expo-router traz estes pacotes para telas que o app não tem (gaveta e animações).
// Ficam fora do APK: deixam o app menor, e um deles passa do limite de 260 letras de caminho do Windows.
// Se um dia o app importar algum deles, tire daqui.
const fora = { platforms: { android: null } };
module.exports = {
  dependencies: {
    'react-native-gesture-handler': fora,
    'react-native-reanimated': fora,
    'react-native-worklets': fora,
  },
};
