-- Una sola forma por marca en locales y etapas (decidido por Jaime 19/12/2026):
-- JLD = Jean Louis David, OMC = Oh My Cut!, LOIDA = Loida, FP = Franck Provost, TBC = The Barber Company.
-- Un disparador normaliza lo que entre después (cargas, altas a mano).
create or replace function marca_normal(p text) returns text language sql immutable as $$
  select case upper(trim(coalesce(p, '')))
    when '' then null
    when 'JLD' then 'Jean Louis David' when 'JEAN LOUIS DAVID' then 'Jean Louis David'
    when 'OMC' then 'Oh My Cut!' when 'OH MY CUT!' then 'Oh My Cut!' when 'OH MY CUT' then 'Oh My Cut!' when 'OHMYCUT' then 'Oh My Cut!'
    when 'LOIDA' then 'Loida'
    when 'FP' then 'Franck Provost' when 'FRANCK PROVOST' then 'Franck Provost'
    when 'TBC' then 'The Barber Company' when 'THE BARBER COMPANY' then 'The Barber Company'
    when 'NLK' then 'Nuevo Look' when 'NUEVO LOOK' then 'Nuevo Look'
    when 'LLONGUERAS' then 'Llongueras' when 'CARLOS CONDE' then 'Carlos Conde' when 'RASEL' then 'Rasel'
    else trim(p) end
$$;

create or replace function marca_normaliza() returns trigger language plpgsql as $$
begin new.marca := marca_normal(new.marca); return new; end $$;

drop trigger if exists locales_marca on locales;
create trigger locales_marca before insert or update of marca on locales for each row execute function marca_normaliza();
drop trigger if exists local_etapas_marca on local_etapas;
create trigger local_etapas_marca before insert or update of marca on local_etapas for each row execute function marca_normaliza();

update locales set marca = marca_normal(marca) where marca is distinct from marca_normal(marca);
update local_etapas set marca = marca_normal(marca) where marca is distinct from marca_normal(marca);
