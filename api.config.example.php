<?php

// Sunucuda api.config.php adıyla kopyala ve doldur. api.config.php git'e eklenmez.
return [
    'db_host' => 'localhost',
    'db_name' => 'cpanelkullanici_cloudjumper',
    'db_user' => 'cpanelkullanici_cj',
    'db_pass' => '',
    'host_password' => '',
    'client_ip_field' => 'HTTP_CF_CONNECTING_IP', // Cloudflare yoksa 'REMOTE_ADDR'
];
