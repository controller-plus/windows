/* Owner hotkeys: parse the complete bounded list before emitting any input. */
static int deck_hotkey_names(const char *json, char names[8][32]) {
    const char *p = value(json, "keys");
    if (!p || *p++ != '[') return 0;
    int count = 0;
    for (;;) {
        while (*p == ' ' || *p == '\t') p++;
        if (count == 8 || *p++ != '"') return 0;
        int n = 0;
        while (*p && *p != '"' && n < 31) {
            if (!( (*p >= 'a' && *p <= 'z') || (*p >= 'A' && *p <= 'Z') || (*p >= '0' && *p <= '9') )) return 0;
            names[count][n++] = *p++;
        }
        if (!n || *p++ != '"') return 0;
        names[count++][n] = 0;
        while (*p == ' ' || *p == '\t') p++;
        if (*p == ']') return count;
        if (*p++ != ',') return 0;
    }
}
static void deck_json_string(const char *text) {
    putchar('"');
    for (const unsigned char *p = (const unsigned char *)text; *p; p++) {
        if (*p == '"' || *p == '\\') { putchar('\\'); putchar(*p); }
        else if (*p < 32) printf("\\u%04x", *p);
        else putchar(*p);
    }
    putchar('"');
}
