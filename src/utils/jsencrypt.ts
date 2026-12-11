import { JSEncrypt } from 'jsencrypt';

// 密钥对生成 http://web.chacuo.net/netrsakeypair

const publicKey = import.meta.env.VITE_APP_RSA_PUBLIC_KEY;

// 响应解密使用当前页面内存中的临时私钥，不进入构建产物。
const responseEncryptor = new JSEncrypt();
responseEncryptor.getKey();

export const getResponsePublicKey = () => responseEncryptor.getPublicKeyB64();

export const decryptResponse = (txt: string) => responseEncryptor.decrypt(txt);

// 加密
export const encrypt = (txt: string) => {
  const encryptor = new JSEncrypt();
  encryptor.setPublicKey(publicKey); // 设置公钥
  return encryptor.encrypt(txt); // 对数据进行加密
};

// 解密
export const decrypt = (txt: string) => {
  const encryptor = new JSEncrypt();
  encryptor.setPrivateKey(privateKey); // 设置私钥
  return encryptor.decrypt(txt); // 对数据进行解密
};
