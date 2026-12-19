-- Plantilla general del plan de pago (v2), basada en el documento de reconocimiento de deuda firmado (mayo 2026).
-- Aplicada en produccion el 19/12/2026. Debe validarla juridico antes de usarla con franquiciados.
update public.acuerdo_plantillas set activa=false where company_id='provalliance' and tipo='plan_pago';
insert into public.acuerdo_plantillas(company_id,tipo,version,titulo,cuerpo,nivel_firma,created_by,activa) values ('provalliance','plan_pago',2,'Reconocimiento de deuda y pago aplazado',$t$# DOCUMENTO DE RECONOCIMIENTO DE DEUDA Y PAGO APLAZADO

En {{ciudad}}, a {{fecha}}.

## REUNIDOS

De una parte, {{compania.intro}}. En adelante, «la Compañía».

Y de otra, {{franquiciado.intro}}. En adelante, «{{franquiciado.corto}}» o «el Franquiciado».

Denominadas en adelante, conjuntamente, las «PARTES». Ambas PARTES se reconocen mutuamente la capacidad legal necesaria para otorgar el presente Acuerdo y

## MANIFIESTAN

PRIMERO. Que las PARTES suscribieron, en fecha {{contrato.fecha}}, un contrato de franquicia para la instalación y explotación de un salón de peluquería en {{salon.direccion}} (en adelante, el «Contrato de Franquicia»).

{{contrato.situacion}}

SEGUNDO. Que, en la fecha en que se suscribe el presente Acuerdo, el Franquiciado adeuda a la Compañía un importe total de {{importe_letras}} ({{importe}}) de principal, consistente en importes vencidos y no pagados, siendo, en consecuencia, deuda líquida, vencida y exigible, de acuerdo con el siguiente detalle:

{{tabla_facturas}}

{{detalle_deuda}}

El Franquiciado reconoce expresamente (i) adeudar los importes relacionados y (ii) que los servicios correspondientes a las facturas relacionadas han sido prestados.

TERCERO. Que, tras las negociaciones mantenidas entre las PARTES en relación con las condiciones de pago de la deuda existente, acuerdan los siguientes

## PACTOS

PRIMERO. Pago aplazado de la deuda. En virtud del presente Acuerdo, la Compañía concede al Franquiciado la posibilidad de abonar el importe detallado en el Manifiesto Segundo de forma aplazada y fraccionada: {{entrada_texto}}en {{num_cuotas}} cuotas mensuales, con vencimiento el día {{dia_pago}} de cada mes, comenzando el {{primera_cuota}} y finalizando el {{ultima_cuota}}.

{{cuotas_texto}}

{{tabla_cuotas}}

Las PARTES acuerdan expresamente que los pagos se imputarán a las cantidades debidas indicadas en el Manifiesto Segundo por orden de antigüedad de su fecha de vencimiento, comenzando por la factura cuyo vencimiento sea más antiguo.

SEGUNDO. Forma de pago. Los pagos se harán por {{forma_pago}}. El Franquiciado autoriza irrevocablemente a la Compañía para que domicilie la totalidad de los pagos identificados en el Pacto Primero en la cuenta bancaria abierta a su nombre con IBAN {{franquiciado.iban}}.

TERCERO. Intereses. {{intereses}}

CUARTO. Resolución anticipada del Acuerdo en caso de impago. En caso de falta de pago de cualquiera de los importes estipulados en el Pacto Primero en sus respectivos vencimientos, o de cualquier otra cantidad que, en el futuro, sea exigible a favor de la Compañía, así como en caso de incumplimiento por parte del Franquiciado de cualquier obligación derivada del Contrato de Franquicia, de sus documentos complementarios o del presente Acuerdo, la Compañía quedará facultada para resolver de pleno derecho el presente Acuerdo, sin necesidad de requerimiento previo.

En tal supuesto, la Compañía podrá exigir, en un solo acto y sin necesidad de notificación previa, el pago íntegro de todas las cantidades pendientes, declarándose el vencimiento anticipado de la totalidad de la deuda no satisfecha a la fecha del incumplimiento. A dicha cantidad, la Compañía se reserva el derecho de añadir (i) cualquier gasto en que hubiera incurrido como consecuencia del incumplimiento del Franquiciado; (ii) los intereses de demora devengados desde la fecha de la falta de pago hasta su completo pago; y (iii) cualquier otro derecho de crédito a su favor, ya devengado o que pudiera devengarse en el futuro.

Asimismo, la Compañía hace expresa reserva de las acciones legales pertinentes en defensa de sus intereses legítimos y en la recuperación de la deuda existente.

QUINTO. Contrato de Franquicia. El presente Acuerdo no modifica ni sustituye las obligaciones del Contrato de Franquicia que sigan vigentes, ni supone renuncia de la Compañía a ningún derecho o acción.

SEXTO. Condiciones particulares: {{condiciones}}.

SÉPTIMO. Confidencialidad. El presente Acuerdo es confidencial. En caso de vulneración de dicha confidencialidad por parte del Franquiciado, la Compañía quedará facultada para aplicar las mismas consecuencias que las recogidas en el Pacto Cuarto.

OCTAVO. Firma electrónica y protección de datos. De acuerdo con el Reglamento (UE) 910/2014 relativo a la identificación electrónica y los servicios de confianza (eIDAS) y la Ley 6/2020, de 11 de noviembre, las PARTES firman el presente Acuerdo por medios electrónicos a través de la plataforma Synqalia, que identifica a cada firmante mediante un enlace personal y un código de un solo uso enviado a su correo electrónico, y conserva un registro de evidencias de cada paso de la firma. Las PARTES reconocen a esta firma plena validez y eficacia, equiparable a la firma manuscrita, y renuncian a cualquier reclamación derivada del uso de este medio de firma.

Los datos personales contenidos en este Acuerdo se tratarán conforme al Reglamento (UE) 2016/679 y a la normativa española de protección de datos, con la única finalidad de gestionar la relación entre las PARTES y la ejecución de este Acuerdo, y se conservarán en servidores situados en la Unión Europea mientras dure dicha relación y los plazos legales que correspondan.

NOVENO. Jurisdicción y fuero. Las PARTES, con renuncia a su propio fuero, si lo tuvieren, se someten a los Juzgados y Tribunales de {{jurisdiccion}} para cualquier controversia relativa a la validez, interpretación o aplicación del presente Acuerdo.

Y en prueba de conformidad, las PARTES firman electrónicamente el presente Acuerdo en el lugar y fecha indicados en el encabezamiento.
$t$,'basica','sistema',true);
