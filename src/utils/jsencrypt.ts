import { JSEncrypt } from 'jsencrypt';

const publicKey = import.meta.env.VITE_APP_RSA_PUBLIC_KEY;
let responseEncryptor: JSEncrypt | undefined;

// 请求加密仍使用服务端公钥；响应解密使用当前浏览器会话临时生成的密钥对。
export const encrypt = (txt: string) => {
  const encryptor = new JSEncrypt();
  encryptor.setPublicKey(publicKey);
  return encryptor.encrypt(txt);
};

function getResponseEncryptor() {
  if (!responseEncryptor) {
    responseEncryptor = new JSEncrypt({ default_key_size: '2048' } as any);
    responseEncryptor.getKey();
  }
  return responseEncryptor;
}

export const getResponsePublicKey = () => {
  const pem = getResponseEncryptor().getPublicKey();
  return pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\\s/g, '');
};

export const decrypt = (txt: string) => getResponseEncryptor().decrypt(txt);
