\getenv app_password DESK_PASSWORD
CREATE ROLE desk LOGIN PASSWORD :'app_password';
CREATE DATABASE desk OWNER desk;
