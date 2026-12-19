package io.github.aganunu.watchlistnative;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Only ciphertext leaves the device-local storage boundary at rest. */
final class ProviderVault {
    private static final String ALIAS = "watchlist.provider.v1";

    private static synchronized SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) throw new IllegalStateException();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    static String process(JSONObject request) throws Exception {
        String binding = request.getString("binding");
        String input = request.getString("value");
        boolean seal = "seal".equals(request.getString("vault"));
        int split=binding.indexOf('|');
        if (split<1 || !binding.substring(0,split).matches("[a-zA-Z0-9-]{1,80}")
                || !(binding.substring(split+1).matches("https://[a-zA-Z0-9._/-]{3,320}/api")
                    || ParserSearch.accepts(binding.substring(split+1)))
                || input.isEmpty() || input.length() > 900) throw new IllegalArgumentException();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        byte[] aad = binding.getBytes(StandardCharsets.UTF_8);
        if (seal) {
            if (!input.matches("[!-~]{1,200}")) throw new IllegalArgumentException();
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            cipher.updateAAD(aad);
            return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." +
                Base64.encodeToString(cipher.doFinal(input.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        }
        String[] parts = input.split("\\.", -1);
        String op=request.getString("vault");
        boolean parser=ParserSearch.accepts(binding.substring(split+1));
        if (!(parser?"search":"open").equals(op) || parts.length != 2) throw new IllegalArgumentException();
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
        cipher.updateAAD(aad);
        return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }
}
